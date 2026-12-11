/**
 * SEVA.GIS - Direct Server-Side Mail & SMTP Engine
 * Native Node.js SMTP transport supporting STARTTLS (port 587), SSL (port 465),
 * Resend/SendGrid/Brevo REST APIs, and EmailOctopus audience sync.
 * Zero external npm dependencies.
 */

import net from 'node:net';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

/**
 * Minimal pure-JS PDF 1.4 fallback when headless Chrome is unavailable.
 * Guarantees every .pdf attachment starts with %PDF-1.4 and opens cleanly.
 */
export function buildMinimalPdfBuffer(title, lines = []) {
  const esc = (s) => String(s || '').replace(/[^\x20-\x7E]/g, ' ').replace(/([\\()])/g, '\\$1');
  const safeLines = [title, ...lines].slice(0, 42).map((l) => esc(l).slice(0, 92));
  let y = 760;
  const textOps = ['BT', '/F1 13 Tf', `50 ${y} Td`, `(${safeLines[0] || 'SEVA.GIS Report'}) Tj`, '/F1 10 Tf'];
  for (let i = 1; i < safeLines.length; i++) {
    y -= 16;
    textOps.push(`0 -16 Td`, `(${safeLines[i]}) Tj`);
  }
  textOps.push('ET');
  const stream = textOps.join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >> stream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}

/**
 * Compile an HTML report into a genuine binary PDF buffer via headless Chrome,
 * falling back to buildMinimalPdfBuffer if Chrome is not present.
 */
export async function renderHtmlToPdfBuffer(htmlContent, fallbackTitle = 'SEVA.GIS Spatial Report') {
  const chrome = findChromeBinary();
  if (chrome) {
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const tmpHtml = path.join(os.tmpdir(), `seva_report_${stamp}.html`);
    const tmpPdf = path.join(os.tmpdir(), `seva_report_${stamp}.pdf`);
    try {
      fs.writeFileSync(tmpHtml, String(htmlContent || ''), 'utf8');
      await execFileAsync(
        chrome,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-sandbox',
          '--disable-dev-shm-usage',
          `--print-to-pdf=${tmpPdf}`,
          '--print-to-pdf-no-header',
          `file://${tmpHtml}`,
        ],
        { timeout: 30000 }
      );
      if (fs.existsSync(tmpPdf)) {
        const pdfBuf = fs.readFileSync(tmpPdf);
        if (pdfBuf.length > 100 && pdfBuf.subarray(0, 4).toString('ascii') === '%PDF') {
          return pdfBuf;
        }
      }
    } catch (err) {
      console.warn('[DirectMail] Headless Chrome PDF compile fallback:', err?.message || err);
    } finally {
      try { if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml); } catch {}
      try { if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf); } catch {}
    }
  }

  const plainText = String(htmlContent || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return buildMinimalPdfBuffer(fallbackTitle, plainText);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isEphemeralFs = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const OUTBOX_DIR = isEphemeralFs ? '/tmp' : path.join(__dirname, 'data');
const OUTBOX_FILE = path.join(OUTBOX_DIR, 'seva_mail_outbox.json');

// Ensure data dir exists
try {
  if (!fs.existsSync(OUTBOX_DIR)) {
    fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  }
} catch {
  // ignore
}

/**
 * Record outgoing email in local outbox ledger for auditability
 */
function recordToOutbox(record) {
  try {
    let history = [];
    if (fs.existsSync(OUTBOX_FILE)) {
      const raw = fs.readFileSync(OUTBOX_FILE, 'utf8');
      history = JSON.parse(raw || '[]');
    }
    history.unshift({
      id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...record,
    });
    fs.writeFileSync(OUTBOX_FILE, JSON.stringify(history.slice(0, 100), null, 2), 'utf8');
  } catch (err) {
    console.warn('[DirectMail] Could not record to outbox ledger:', err.message);
  }
}

function isPrivateOrLocalHostname(host) {
  const h = String(host || '').toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h.endsWith('.local') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
  );
}

function wrapBase64Lines(b64) {
  return String(b64 || '').replace(/(.{1,76})/g, '$1\r\n').trim();
}

/**
 * RFC 8620 JMAP submission transport for stalwartlabs/mail-server (and compatible JMAP servers).
 */
export async function sendViaJmapSubmission({ jmapUrl, username, pass, from, to, subject, html, text }) {
  const raw = String(jmapUrl || '').trim().replace(/\/+$/, '');
  if (!raw) throw new Error('JMAP URL is required');
  const sessionUrl = raw.endsWith('/jmap/session') || raw.endsWith('/.well-known/jmap')
    ? raw
    : `${raw}/.well-known/jmap`;

  const authHeader = pass && !username
    ? `Bearer ${pass}`
    : `Basic ${Buffer.from(`${username}:${pass}`).toString('base64')}`;

  const sessRes = await fetch(sessionUrl, {
    method: 'GET',
    headers: { 'Authorization': authHeader, 'Accept': 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!sessRes.ok) {
    throw new Error(`JMAP session returned HTTP ${sessRes.status}`);
  }
  const session = await sessRes.json();
  const apiUrl = session.apiUrl || `${new URL(sessionUrl).origin}/jmap`;
  const accountId =
    session.primaryAccounts?.['urn:ietf:params:jmap:submission'] ||
    session.primaryAccounts?.['urn:ietf:params:jmap:mail'] ||
    Object.keys(session.accounts || {})[0];
  if (!accountId) throw new Error('No JMAP mail/submission account found in session.');

  const prepRes = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Authorization': authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'],
      methodCalls: [
        ['Mailbox/get', { accountId }, 'm0'],
        ['Identity/get', { accountId }, 'i0'],
      ],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!prepRes.ok) throw new Error(`JMAP preparation returned HTTP ${prepRes.status}`);
  const prepJson = await prepRes.json();
  const mailboxes = prepJson.methodResponses?.find((r) => r[0] === 'Mailbox/get')?.[1]?.list || [];
  const identities = prepJson.methodResponses?.find((r) => r[0] === 'Identity/get')?.[1]?.list || [];
  const draftBox = mailboxes.find((m) => m.role === 'drafts') || mailboxes.find((m) => m.role === 'sent') || mailboxes[0];
  const identity = identities.find((id) => id.email === username) || identities[0];
  if (!draftBox?.id || !identity?.id) {
    throw new Error('JMAP account is missing a mailbox or sender identity.');
  }

  const fromEmail = from.replace(/.*<([^>]+)>.*/, '$1') || identity.email || username;
  const subRes = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Authorization': authHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'],
      methodCalls: [
        [
          'Email/set',
          {
            accountId,
            create: {
              draft: {
                mailboxIds: { [draftBox.id]: true },
                from: [{ email: fromEmail }],
                to: [{ email: to }],
                subject,
                bodyValues: { body: { value: html || text || '', charset: 'utf-8' } },
                htmlBody: [{ partId: 'body', type: 'text/html' }],
              },
            },
          },
          'e0',
        ],
        [
          'EmailSubmission/set',
          {
            accountId,
            create: {
              sub0: { identityId: identity.id, emailId: '#draft' },
            },
          },
          's0',
        ],
      ],
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!subRes.ok) throw new Error(`JMAP submission returned HTTP ${subRes.status}`);
  const subJson = await subRes.json();
  const createdSub = subJson.methodResponses?.find((r) => r[0] === 'EmailSubmission/set')?.[1]?.created?.sub0;
  if (!createdSub?.id) {
    const errInfo = subJson.methodResponses?.find((r) => r[0] === 'error' || r[1]?.notCreated)?.[1];
    throw new Error(`JMAP EmailSubmission rejected: ${JSON.stringify(errInfo || {})}`);
  }

  return {
    success: true,
    delivered: true,
    transport: 'stalwart-jmap',
    id: createdSub.id,
    message: `Email successfully delivered to ${to} via Stalwart JMAP (${new URL(sessionUrl).host})!`,
  };
}

/**
 * HTTP JSON submission transport for Cloudflare Mail Worker (mailflare pattern) or Eigen REST bridges.
 */
export async function sendViaMailWorker({ workerUrl, apiKey, from, to, subject, html, text, filename, fileContentBase64, backendLabel = 'mailflare-worker' }) {
  const url = String(workerUrl || '').trim();
  if (!url) throw new Error('Mail Worker URL is required');
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey && String(apiKey).trim()) {
    headers['Authorization'] = `Bearer ${String(apiKey).trim()}`;
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email: to,
      to,
      from,
      subject,
      html,
      htmlContent: html,
      text,
      attachment: filename && fileContentBase64 ? { filename, contentBase64: fileContentBase64 } : undefined,
    }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.delivered === false) {
    throw new Error(data.error || data.message || `Mail Worker returned HTTP ${res.status}`);
  }
  return {
    success: true,
    delivered: true,
    transport: data.transport || backendLabel,
    id: data.id,
    message: data.message || `Email delivered to ${to} via ${backendLabel}!`,
  };
}

/**
 * Low-level SMTP client using Node net and tls (compatible with docker-mailserver, Mailcow, Stalwart SMTP, Eigen, Gmail)
 */
function sendViaNativeSmtp({ host, port, user, pass, secure, allowSelfSigned, from, to, subject, html, text, filename, fileContentBase64, attachments }) {
  return new Promise((resolve, reject) => {
    const isDirectTls = secure || port === 465;
    const verifyTls = allowSelfSigned === true || isPrivateOrLocalHostname(host) ? false : true;
    const boundary = `----=_Part_SEVA_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    let socket;
    let buffer = '';
    let step = 0;
    let useAuthPlain = false;
    const timeoutTimer = setTimeout(() => {
      cleanup();
      reject(new Error(`SMTP connection timed out after 15s contacting ${host}:${port}`));
    }, 15000);

    function cleanup() {
      clearTimeout(timeoutTimer);
      if (socket) {
        socket.removeAllListeners();
        socket.destroy();
      }
    }

    function sendLine(str) {
      if (socket && socket.writable) {
        socket.write(str + '\r\n');
      }
    }

    function onConnect() {
      // Waiting for 220 banner
    }

    function handleData(chunk) {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop(); // keep partial

      for (const line of lines) {
        if (!line) continue;
        const code = parseInt(line.slice(0, 3), 10);
        const isLast = line.charAt(3) !== '-';
        if (line.toUpperCase().includes('AUTH') && line.toUpperCase().includes('PLAIN') && !line.toUpperCase().includes('LOGIN')) {
          useAuthPlain = true;
        }

        if (!isLast) continue; // Multi-line response continuation

        // Handle SMTP states
        if (code >= 400 && code <= 599) {
          cleanup();
          return reject(new Error(`SMTP Error (${code}): ${line}`));
        }

        switch (step) {
          case 0: // Received 220 greeting banner
            step = 1;
            sendLine(`EHLO localhost`);
            break;

          case 1: // Received 250 after EHLO
            if (!isDirectTls && (port === 587 || port === 25)) {
              step = 2;
              sendLine(`STARTTLS`);
            } else if (useAuthPlain) {
              step = 6;
              sendLine(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass}`).toString('base64')}`);
            } else {
              step = 4;
              sendLine(`AUTH LOGIN`);
            }
            break;

          case 2: // Received 220 after STARTTLS
            step = 3;
            // Upgrade connection to TLS
            socket.removeAllListeners('data');
            socket = tls.connect({ socket, host, servername: host, rejectUnauthorized: verifyTls }, () => {
              socket.on('data', handleData);
              step = 3;
              sendLine(`EHLO localhost`);
            });
            socket.on('error', (err) => {
              cleanup();
              reject(err);
            });
            break;

          case 3: // Received 250 after STARTTLS EHLO
            if (useAuthPlain) {
              step = 6;
              sendLine(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass}`).toString('base64')}`);
            } else {
              step = 4;
              sendLine(`AUTH LOGIN`);
            }
            break;

          case 4: // Received 334 for username
            step = 5;
            sendLine(Buffer.from(user).toString('base64'));
            break;

          case 5: // Received 334 for password
            step = 6;
            sendLine(Buffer.from(pass).toString('base64'));
            break;

          case 6: // Received 235 Authentication successful
            step = 7;
            sendLine(`MAIL FROM:<${from.replace(/.*<([^>]+)>.*/, '$1')}>`);
            break;

          case 7: // Received 250 Sender OK
            step = 8;
            sendLine(`RCPT TO:<${to}>`);
            break;

          case 8: // Received 250 Recipient OK
            step = 9;
            sendLine(`DATA`);
            break;

          case 9: // Received 354 Start mail input
            step = 10;
            // Build full RFC 2822 message (supports multiple attachments)
            const extraAttachments = Array.isArray(attachments) && attachments.length > 0
              ? attachments
              : (filename && fileContentBase64 ? [{ filename, contentBase64: fileContentBase64, contentType: filename.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream' }] : []);
            const attachmentParts = extraAttachments.map((att) => [
              `--${boundary}`,
              `Content-Type: ${att.contentType || (String(att.filename).endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream')}; name="${att.filename}"`,
              `Content-Disposition: attachment; filename="${att.filename}"`,
              `Content-Transfer-Encoding: base64`,
              ``,
              wrapBase64Lines(att.contentBase64 || att.content || ''),
              ``,
            ].join('\r\n'));

            const rawMessage = [
              `From: ${from}`,
              `To: ${to}`,
              `Subject: ${subject}`,
              `Date: ${new Date().toUTCString()}`,
              `MIME-Version: 1.0`,
              `Content-Type: multipart/mixed; boundary="${boundary}"`,
              ``,
              `--${boundary}`,
              `Content-Type: text/html; charset=utf-8`,
              `Content-Transfer-Encoding: 8bit`,
              ``,
              html,
              ``,
              ...attachmentParts,
              `--${boundary}--`,
              `.`
            ].join('\r\n');

            sendLine(rawMessage);
            break;

          case 10: // Received 250 OK Message accepted for delivery
            step = 11;
            sendLine(`QUIT`);
            cleanup();
            resolve({
              success: true,
              delivered: true,
              transport: 'smtp',
              host,
              message: `Email successfully delivered to ${to} via SMTP (${host})!`,
            });
            break;

          default:
            break;
        }
      }
    }

    if (isDirectTls) {
      socket = tls.connect({ host, port, servername: host, rejectUnauthorized: verifyTls }, onConnect);
    } else {
      socket = net.connect({ host, port }, onConnect);
    }

    socket.on('data', handleData);
    socket.on('error', (err) => {
      cleanup();
      reject(err);
    });
  });
}

/**
 * Master Direct Email Dispatcher
 */
export async function dispatchReportEmail(payload) {
  const email = (payload.email || payload.recipientEmail || '').trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('A valid recipient email address is required');
  }

  const farmName = payload.farmName || 'Field Parcel';
  const reportId = payload.reportId || `SEVA-${Date.now()}`;
  const format = (payload.format || 'pdf').toLowerCase();
  const filename = payload.filename || `${farmName.replace(/[^a-zA-Z0-9_-]/g, '_')}_SEVA_GIS.${format}`;
  const subject = payload.subject || `[SEVA·GIS Report] Spatial Intelligence for ${farmName} (${format.toUpperCase()})`;

  const ndvi = payload.ndvi !== undefined && payload.ndvi !== null ? Number(payload.ndvi).toFixed(2) : '—';
  const ndmi = payload.ndmi !== undefined && payload.ndmi !== null ? Number(payload.ndmi).toFixed(2) : '—';
  const area = payload.areaHa !== undefined && payload.areaHa !== null ? `${Number(payload.areaHa).toFixed(2)} ha` : '—';

  // Construct styled HTML body
  const htmlBody = payload.htmlContent || `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>SEVA·GIS Spatial Intelligence Report</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #0f172a;">
  <div style="max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1.5px solid #10b981; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.08);">
    <div style="background: linear-gradient(135deg, #064e3b 0%, #047857 50%, #10b981 100%); padding: 28px 24px; color: #ffffff; text-align: center;">
      <div style="display: inline-block; background: rgba(255,255,255,0.2); padding: 4px 14px; border-radius: 999px; font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 8px;">🛰️ Sentinel-2 L2A Earth Observation</div>
      <h1 style="margin: 0; font-size: 22px;">SEVA·GIS Spatial Intelligence Report</h1>
      <p style="margin: 4px 0 0; opacity: 0.9; font-size: 13.5px;">Parcel: <b>${farmName}</b> (Report ID: ${reportId})</p>
    </div>
    <div style="padding: 24px;">
      <p style="font-size: 14px; line-height: 1.6; color: #334155;">
        Dear Custodian,<br><br>
        Your requested remote sensing report for <b>${farmName}</b> has been compiled and is attached directly to this message as <b>${filename}</b>.
      </p>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 20px 0;">
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 12px;">
          <div style="font-size: 11.5px; color: #64748b; text-transform: uppercase;">Canopy Greenness (NDVI)</div>
          <div style="font-size: 22px; font-weight: 800; color: #047857;">${ndvi}</div>
          <div style="font-size: 11px; color: #10b981;">Sentinel-2 Surface Reflectance</div>
        </div>
        <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 12px;">
          <div style="font-size: 11.5px; color: #64748b; text-transform: uppercase;">Canopy Water Index (NDMI)</div>
          <div style="font-size: 22px; font-weight: 800; color: #0284c7;">${ndmi}</div>
          <div style="font-size: 11px; color: #0ea5e9;">Moisture from NIR &amp; SWIR</div>
        </div>
      </div>
      <div style="background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 8px; padding: 14px; margin: 16px 0;">
        <div style="font-weight: 700; font-size: 13px; color: #0f172a;">📎 Attached File: ${filename}</div>
        <div style="font-size: 12px; color: #64748b; margin-top: 2px;">Format: ${format.toUpperCase()} · Area: ${area} · Generated directly on your request.</div>
      </div>
      <p style="font-size: 12px; color: #64748b; font-style: italic; margin-top: 16px;">
        "Built for the ground. Open to everyone. Earth intelligence in the spirit of selfless service."
      </p>
    </div>
    <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 20px; font-size: 11.5px; color: #64748b; text-align: center;">
      Live WebGIS Platform: <a href="https://sevagis.dpdns.org" style="color: #047857; font-weight: 600;">https://sevagis.dpdns.org</a>
    </div>
  </div>
</body>
</html>
  `.trim();

  // Prepare base64 attachments (one real PDF/file per selected language if payload.reports is supplied)
  const attachments = [];
  if (Array.isArray(payload.reports) && payload.reports.length > 0) {
    for (const rep of payload.reports) {
      const repLang = String(rep.lang || 'en').toUpperCase();
      const repFmt = String(rep.format || format || 'pdf').toLowerCase();
      const repName = rep.filename || `${farmName.replace(/[^a-zA-Z0-9_-]/g, '_')}_SEVA_GIS_${repLang}.${repFmt}`;
      const repHtml = rep.htmlContent || htmlBody;
      let contentBase64 = rep.attachmentBase64 || '';
      if (!contentBase64) {
        if (repFmt === 'pdf' || repName.toLowerCase().endsWith('.pdf')) {
          const pdfBuf = await renderHtmlToPdfBuffer(repHtml, `SEVA.GIS Report (${repLang}) - ${farmName}`);
          contentBase64 = pdfBuf.toString('base64');
        } else {
          contentBase64 = Buffer.from(repHtml, 'utf8').toString('base64');
        }
      }
      attachments.push({
        filename: repName,
        contentBase64,
        contentType: repName.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream',
      });
    }
  } else {
    let singleBase64 = payload.attachmentBase64 || '';
    if (!singleBase64) {
      if (format === 'pdf' || filename.toLowerCase().endsWith('.pdf')) {
        const pdfBuf = await renderHtmlToPdfBuffer(htmlBody, `SEVA.GIS Report - ${farmName}`);
        singleBase64 = pdfBuf.toString('base64');
      } else {
        singleBase64 = Buffer.from(htmlBody, 'utf8').toString('base64');
      }
    }
    attachments.push({
      filename,
      contentBase64: singleBase64,
      contentType: filename.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream',
    });
  }
  const fileContentBase64 = attachments[0]?.contentBase64 || '';
  const emailSummaryHtml = payload.reports && payload.reports.length > 0
    ? `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:20px;color:#0f172a;"><h2 style="color:#065f46;margin-top:0;">SEVA·GIS Cartographic Report — ${farmName}</h2><p>Attached are <b>${attachments.length}</b> requested report file(s): ${attachments.map(a => a.filename).join(', ')}.</p><p>Mean NDVI: <b>${ndvi}</b> · Mean NDMI: <b>${ndmi}</b> · Area: <b>${area}</b></p><p style="font-size:12px;color:#64748b;">Generated by SEVA·GIS (https://sevagis.dpdns.org)</p></body></html>`
    : htmlBody;

  // 1. Check JMAP (Stalwart Mail Server RFC 8620), Worker (Mailflare / Eigen), then SMTP (Docker-Mailserver, Mailcow, Eigen, Gmail)
  const smtpConfig = payload.smtpConfig || {};
  const mailServer = payload.mailServerConfig || {};
  const jmapUrl = mailServer.jmapUrl || process.env.JMAP_URL || '';
  const jmapUser = mailServer.jmapUser || smtpConfig.user || process.env.JMAP_USER || '';
  const jmapPass = mailServer.jmapPass || smtpConfig.pass || process.env.JMAP_PASS || '';
  const workerUrl = mailServer.workerUrl || process.env.MAIL_WORKER_URL || '';
  const workerToken = mailServer.workerToken || process.env.MAIL_WORKER_TOKEN || '';

  const smtpHost = smtpConfig.host || process.env.SMTP_HOST || '';
  const smtpPort = Number(smtpConfig.port || process.env.SMTP_PORT || (smtpConfig.secure ? 465 : 587));
  const smtpUser = smtpConfig.user || process.env.SMTP_USER || '';
  const smtpPass = smtpConfig.pass || process.env.SMTP_PASS || '';
  const smtpFrom = smtpConfig.user || jmapUser || process.env.SMTP_FROM || `SEVA·GIS Sahayak <notifications@sevagis.dpdns.org>`;
  const smtpSecure = Boolean(smtpConfig.secure || process.env.SMTP_SECURE === 'true' || smtpPort === 465);
  const allowSelfSigned = Boolean(smtpConfig.allowSelfSigned || process.env.SMTP_ALLOW_SELF_SIGNED === 'true');

  let dispatchResult = null;
  let lastTransportError = '';

  if (jmapUrl && jmapPass) {
    try {
      dispatchResult = await sendViaJmapSubmission({
        jmapUrl,
        username: jmapUser,
        pass: jmapPass,
        from: smtpFrom,
        to: email,
        subject,
        html: htmlBody,
        text: `SEVA.GIS Report: ${farmName}. Mean NDVI: ${ndvi}, NDMI: ${ndmi}.`,
      });
    } catch (jmapErr) {
      lastTransportError = jmapErr.message;
      console.warn('[DirectMail] Stalwart JMAP warning:', jmapErr.message);
    }
  }

  if (!dispatchResult && workerUrl) {
    try {
      dispatchResult = await sendViaMailWorker({
        workerUrl,
        apiKey: workerToken,
        from: smtpFrom,
        to: email,
        subject,
        html: emailSummaryHtml,
        text: `SEVA.GIS Report: ${farmName}. Mean NDVI: ${ndvi}, NDMI: ${ndmi}. Attached: ${attachments.map(a => a.filename).join(', ')}`,
        filename: attachments[0]?.filename || filename,
        fileContentBase64,
        attachments,
        backendLabel: mailServer.backend || 'mailflare-worker',
      });
    } catch (workerErr) {
      lastTransportError = workerErr.message;
      console.warn('[DirectMail] Mail Worker warning:', workerErr.message);
    }
  }

  // If SMTP is provided, send through live SMTP connection
  if (!dispatchResult && smtpHost && smtpUser && smtpPass) {
    try {
      console.log(`[DirectMail] Transmitting report (${format.toUpperCase()}) to ${email} via SMTP (${smtpHost}:${smtpPort})...`);
      dispatchResult = await sendViaNativeSmtp({
        host: smtpHost,
        port: smtpPort,
        user: smtpUser,
        pass: smtpPass,
        secure: smtpSecure,
        allowSelfSigned,
        from: smtpFrom,
        to: email,
        subject,
        html: emailSummaryHtml,
        text: `SEVA.GIS Report: ${farmName}. Mean NDVI: ${ndvi}, NDMI: ${ndmi}. Attached: ${attachments.map(a => a.filename).join(', ')}`,
        filename: attachments[0]?.filename || filename,
        fileContentBase64,
        attachments,
      });
    } catch (smtpErr) {
      lastTransportError = smtpErr.message;
      console.warn(`[DirectMail] SMTP dispatch warning:`, smtpErr.message);
      // Fallback continues
    }
  }

  // 2. Check for Resend API
  if (!dispatchResult && process.env.RESEND_API_KEY) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM || 'SEVA·GIS <reports@sevagis.dpdns.org>',
          to: [email],
          subject,
          html: emailSummaryHtml,
          attachments: attachments.map(a => ({
            filename: a.filename,
            content: a.contentBase64,
          })),
        }),
      });
      if (resendRes.ok) {
        const rJson = await resendRes.json();
        dispatchResult = {
          success: true,
          delivered: true,
          transport: 'resend',
          id: rJson.id,
          message: `Report successfully delivered to ${email} via Resend Cloud API!`,
        };
      }
    } catch (rErr) {
      console.warn('[DirectMail] Resend API exception:', rErr.message);
    }
  }

  // 3. Sync to EmailOctopus list (as an audience subscriber & notification)
  const eoApiKey = payload.apiKey || process.env.EMAIL_OCTOPUS_API_KEY || process.env.VITE_EMAIL_OCTOPUS_API_KEY;
  const eoListId = payload.listId || process.env.EMAIL_OCTOPUS_LIST_ID || process.env.VITE_EMAIL_OCTOPUS_LIST_ID;
  if (eoApiKey && eoListId) {
    try {
      await fetch(`https://emailoctopus.com/api/1.6/lists/${eoListId}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: eoApiKey,
          email_address: email,
          fields: { FirstName: farmName },
          tags: ['SEVA-GIS-Direct-Dispatch'],
          status: 'SUBSCRIBED',
        }),
      }).catch(() => null);
    } catch {
      // non-blocking
    }
  }

  // 4. Honest fallback status when neither SMTP, JMAP, Mailflare Worker, nor Resend delivered the message
  if (!dispatchResult) {
    dispatchResult = {
      success: false,
      delivered: false,
      needsClientFallback: true,
      transport: 'unconfigured',
      message: lastTransportError
        ? `Mail relay failed (${lastTransportError}). Prepared Gmail Web, Phone Mail App & .eml bundle for ${email}.`
        : `No SMTP, Stalwart JMAP, Mailflare Worker, or Resend credentials are configured yet. Prepared Gmail Web, Phone Mail App & .eml bundle for ${email}.`,
    };
  }

  if (dispatchResult.delivered) {
    recordToOutbox({
      recipient: email,
      farmName,
      reportId,
      format,
      filename,
      transport: dispatchResult.transport,
      subject,
    });
  }

  return dispatchResult;
}
