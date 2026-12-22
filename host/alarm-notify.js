'use strict';
/* How a STATS alarm reaches a person: Telegram AND email, both tried, every time.
   Shared by host/slate-alarm.js and host/tipoff-alarm.js.

   An alarm is only real if it arrives. Telegram counts as delivered only on
   {"ok":true}; email only when Resend returns a message id. notify() is true
   only if BOTH were delivered, so a dead channel turns the run red (exit 3)
   instead of rotting quietly. The old pattern, curl >/dev/null || true, was
   silent for a month.

   ALERT_EMAIL is a secret: this repo is public, so the address never appears in it. */

async function telegram(text) {
  const tok = process.env.TELEGRAM_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!tok || !chat) { console.error('ALARM NOT DELIVERED: TELEGRAM_TOKEN / TELEGRAM_CHAT_ID not set'); return false; }
  try {
    const r = await fetch(`https://api.telegram.org/bot${tok}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (j.ok === true) { console.log('telegram: delivered'); return true; }
    console.error(`ALARM NOT DELIVERED: telegram answered HTTP ${r.status} ${j.description || ''}`);
    return false;
  } catch (e) { console.error('ALARM NOT DELIVERED: ' + (e.cause || e).toString()); return false; }
}

async function email(text, ua) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL;
  if (!key || !to) { console.error('EMAIL NOT DELIVERED: RESEND_API_KEY / ALERT_EMAIL not set'); return false; }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      /* Resend refuses requests with no User-Agent of their own */
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'user-agent': ua || 'stats-alarm/1' },
      body: JSON.stringify({ from: 'Ops alarms <alerts@mail.financewisdom.io>', to: [to],
                             subject: text.split('\n')[0].slice(0, 140), text }),
    });
    const j = await r.json().catch(() => ({}));
    if (j.id) { console.log('email: delivered'); return true; }
    console.error(`EMAIL NOT DELIVERED: resend answered HTTP ${r.status} ${j.message || ''}`);
    return false;
  } catch (e) { console.error('EMAIL NOT DELIVERED: ' + (e.cause || e).toString()); return false; }
}

async function notify(text, ua) {
  const t = await telegram(text);
  const m = await email(text, ua);
  return t && m;
}

module.exports = { telegram, email, notify };
