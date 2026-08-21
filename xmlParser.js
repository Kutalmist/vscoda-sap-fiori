function parseXML(xmlStr) {
  const cleaned = xmlStr
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .trim();

  const len = cleaned.length;
  let i = 0;

  function skipWhitespace() {
    while (i < len && /\s/.test(cleaned[i])) i++;
  }

  function parseAttrs(attrStr) {
    const attrs = {};
    const re = /([a-zA-Z0-9_.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(attrStr))) {
      attrs[m[1]] = m[2] !== undefined ? m[2] : m[3];
    }
    return attrs;
  }

  function parseElement() {
    i++; // skip '<'
    const nameStart = i;
    while (i < len && !/[\s>/]/.test(cleaned[i])) i++;
    const tagName = cleaned.slice(nameStart, i);

    const attrStart = i;
    while (i < len && cleaned[i] !== '>' && !(cleaned[i] === '/' && cleaned[i + 1] === '>')) i++;
    const attrStr = cleaned.slice(attrStart, i);
    const attrs = parseAttrs(attrStr);

    let selfClosing = false;
    if (cleaned[i] === '/' && cleaned[i + 1] === '>') {
      selfClosing = true;
      i += 2;
    } else if (cleaned[i] === '>') {
      i++;
    }

    const node = { tag: tagName, attrs, children: [], text: '' };
    if (selfClosing) return node;

    while (i < len) {
      if (cleaned[i] === '<') {
        if (cleaned[i + 1] === '/') {
          i += 2;
          while (i < len && cleaned[i] !== '>') i++;
          i++;
          break;
        }
        node.children.push(parseElement());
      } else {
        const textStart = i;
        while (i < len && cleaned[i] !== '<') i++;
        const text = cleaned.slice(textStart, i).trim();
        if (text) node.text += text;
      }
    }
    return node;
  }

  skipWhitespace();
  if (cleaned[i] !== '<') {
    throw new Error('Gecersiz XML icerigi');
  }
  return parseElement();
}

module.exports = { parseXML };
