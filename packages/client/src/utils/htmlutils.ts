export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&'   ? 
      '&amp;'   : 
      c === '<' ? '&lt;' : 
      c === '>' ? '&gt;' : 
      c === '"' ? '&quot;': 
      '&#39;',
  );
}

const GTA_COLORS: Record<string, string> = {
  r: '#e04848',
  b: '#5ca0e6',
  g: '#6ac46a',
  y: '#efd24d',
  p: '#a77fd8',
  o: '#f09a3e',
  c: '#9b9b9b',
  m: '#6b6b6b',
  u: '#111111',
  s: '#ffffff',
  w: '#ffffff',
  q: '#e07fb6',
  l: '#111111',
};

export function gtaToHtml(text: string): string {
  const parts = String(text).split(/~([a-zA-Z])~/);

  let html = '';
  const closers: string[] = [];

  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) {
      html += escapeHtml(parts[i]);
      continue;
    }

    const code = parts[i].toLowerCase();
    if (code === 'n') 
      html += '<br>';
    else if (code === 'h') {
      html += '<b>';
      closers.push('</b>');
    } else if (GTA_COLORS[code]) {
      html += `<span style="color:${GTA_COLORS[code]}">`;
      closers.push('</span>');
    }
  }

  return html + closers.reverse().join('');
}

const NAMED: Record<string, string> = {
  red: '#ff4d4d',
  green: '#5cd65c',
  blue: '#4d94ff',
  yellow: '#ffd24d',
  white: '#ffffff',
  black: '#000000',
  orange: '#ff9933',
  purple: '#b366ff',
  grey: '#999999',
  gray: '#999999',
};

export function chatToHtml(text: string): string {
  const parts = String(text).split(/!\{([^}]*)\}/);
  let html = '';
  let open = 0;

  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) {
      html += escapeHtml(parts[i]);
      continue;
    }
    const raw = parts[i].trim();
    
    const color = /^#?[0-9a-f]{6}$/i.test(raw) ? 
      (raw.startsWith('#') ? raw : `#${raw}`) : 
      NAMED[raw.toLowerCase()];

    if (color) {
      html += `<span style="color:${color}">`;
      open++;
    }
  }

  return html + '</span>'.repeat(open);
}