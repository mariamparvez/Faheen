// SMS segment math. GSM-7 basic chars cost 1, extension chars cost 2; anything else forces UCS-2 (Unicode).
const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€\f";

function segments(text) {
  let units = 0, unicode = false;
  for (const ch of text) {
    if (GSM.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else { unicode = true; break; }
  }
  if (unicode) units = [...text].reduce((n, ch) => n + (ch.codePointAt(0) > 0xffff ? 2 : 1), 0);
  const single = unicode ? 70 : 160, multi = unicode ? 67 : 153;
  const parts = units <= single ? 1 : Math.ceil(units / multi);
  const cap = parts === 1 ? single : parts * multi;
  return { units, unicode, parts, left: cap - units };
}

if (typeof module !== "undefined") module.exports = { segments };
