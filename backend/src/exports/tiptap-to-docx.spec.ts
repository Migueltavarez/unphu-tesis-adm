import * as JSZip from 'jszip';
import { buildDocx } from './tiptap-to-docx.helper';

const p = (text: string, marks?: { type: string; attrs?: object }[]) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] });
const item = (...content: any[]) => ({ type: 'listItem', content });
const xml = async (sections: any[]) => {
  const zip = await JSZip.loadAsync(await buildDocx({ title: 'Título', career: 'Ingeniería Civil', author: 'Ana Pérez' }, sections));
  return zip.file('word/document.xml')!.async('string');
};

describe('exportación a Word', () => {
  it('respeta el orden del documento y conserva los capítulos sin texto propio', async () => {
    const out = await xml([
      { title: 'Capítulo I', content: null },
      { title: 'Planteamiento', depth: 1, content: { type: 'doc', content: [p('uno')] } },
      { title: 'Capítulo II', content: { type: 'doc', content: [p('dos')] } },
    ]);
    const at = ['Capítulo I<', 'Planteamiento', 'uno', 'Capítulo II<', 'dos'].map((t) => out.indexOf(t));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('las listas conservan negritas y niveles, y cada lista numerada empieza de nuevo', async () => {
    const list = { type: 'orderedList', content: [item(p('fuerte', [{ type: 'bold' }]), { type: 'bulletList', content: [item(p('interior'))] })] };
    const out = await xml([{ title: 'S', content: { type: 'doc', content: [list, list] } }]);
    expect(out).toContain('<w:b/>');
    expect(out).toContain('interior');
    expect(out).toContain('<w:ilvl w:val="1"/>');
    expect(new Set([...out.matchAll(/<w:ilvl w:val="0"\/><w:numId w:val="(\d+)"/g)].map((m) => m[1])).size).toBe(2);
  });

  it('una imagen no desaparece en silencio y los enlaces peligrosos quedan como texto', async () => {
    const out = await xml([{ title: 'S', content: { type: 'doc', content: [
      { type: 'image', attrs: { alt: 'Mapa' } }, p('clic', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]),
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell' }] }] },
    ] } }]);
    expect(out).toContain('Mapa');
    expect(out).not.toContain('javascript');
  });
});
