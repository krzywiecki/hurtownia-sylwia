// Order e-mails sent from the shop's Gmail account (2-step verification + App Password).
import nodemailer from "nodemailer";

const { GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;
const TO = process.env.ORDER_EMAIL_TO || "katarzyna.krzywiecka.hurt@gmail.com";

const transport = GMAIL_USER && GMAIL_APP_PASSWORD
  ? nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true,
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD.replace(/\s/g, "") },
    })
  : null;

export const mailConfigured = !!transport;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = n => Number(n).toLocaleString("pl-PL", { maximumFractionDigits: 2 });
const few = q => Number.isInteger(q) && q % 10 >= 2 && q % 10 <= 4 && (q % 100 < 10 || q % 100 >= 20);
const FORMS = { karton: ["karton", "kartony", "kartonów"], doniczka: ["doniczka", "doniczki", "doniczek"], "pęczek": ["pęczek", "pęczki", "pęczków"] };
const unit = (u, q) => FORMS[u] ? FORMS[u][q === 1 ? 0 : few(q) ? 1 : 2] : u;
const day = iso => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
};

export async function sendOrderMail(o) {
  const subject = `Zamówienie: ${o.company} – dostawa ${day(o.delivery)}, od ${o.time}`;
  const head = [
    `Firma / lokal: ${o.company}`,
    o.phone && `Telefon: ${o.phone}`,
    `Dostawa: ${day(o.delivery)}, od godz. ${o.time}`,
    o.note && `Uwagi: ${o.note}`,
  ].filter(Boolean);
  const text = [...head, "", ...o.items.map(i => `- ${i.name}: ${num(i.qty)} ${unit(i.unit, i.qty)}${i.note ? ` (${i.note})` : ""}`),
    "", `Nr zamówienia: ${o.id}`].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
    ${head.map(l => `<p style="margin:0 0 4px">${esc(l)}</p>`).join("")}
    <table style="border-collapse:collapse;margin-top:14px">
      <tr><th align="left" style="padding:6px 12px;border-bottom:2px solid #d12323">Produkt</th>
          <th align="right" style="padding:6px 12px;border-bottom:2px solid #d12323">Ilość</th>
          <th align="left" style="padding:6px 12px;border-bottom:2px solid #d12323">Uwagi</th></tr>
      ${o.items.map(i => `<tr><td style="padding:6px 12px;border-bottom:1px solid #eee">${esc(i.name)}</td>
        <td align="right" style="padding:6px 12px;border-bottom:1px solid #eee;white-space:nowrap"><b>${num(i.qty)} ${esc(unit(i.unit, i.qty))}</b></td>
        <td style="padding:6px 12px;border-bottom:1px solid #eee">${esc(i.note)}</td></tr>`).join("")}
    </table>
    <p style="color:#888;font-size:12px;margin-top:16px">Nr zamówienia: ${esc(o.id)}</p></div>`;

  if (!transport) {
    console.log(`[mail not configured] would send to ${TO}:\n${subject}\n${text}`);
    return;
  }
  await transport.sendMail({ from: `"Hurtownia Sylwia – zamówienia" <${GMAIL_USER}>`, to: TO, subject, text, html });
}
