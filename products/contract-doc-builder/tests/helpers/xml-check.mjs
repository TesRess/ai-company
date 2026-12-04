// XML がきちんと閉じているかの簡単な確かめ（Office が開けない形を早めに見つけるため）。
// 完全な検証ではない: タグの対応、属性の引用符、& の書き方だけを見る。
export function checkXml(xml) {
  const errors = [];
  const stack = [];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let last = 0;
  let m;
  const checkText = (t) => {
    if (/[<>]/.test(t.replace(/>/g, ''))) errors.push(`不正な < : ${t.slice(0, 40)}`);
    const amp = t.match(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);
    if (amp) errors.push(`不正な & : ${t.slice(0, 40)}`);
  };
  while ((m = re.exec(xml))) {
    checkText(xml.slice(last, m.index));
    last = re.lastIndex;
    if (!m[2]) continue;
    checkText(m[3] ?? '');
    if (m[1]) {
      const open = stack.pop();
      if (open !== m[2]) errors.push(`閉じタグが合わない: <${open}> に </${m[2]}>`);
    } else if (!m[4]) stack.push(m[2]);
  }
  checkText(xml.slice(last));
  if (stack.length) errors.push(`閉じていないタグ: ${stack.join(', ')}`);
  return errors;
}
