import { embeddedImage } from './embedded-image';
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  AlignmentType, Table, TableRow, TableCell, BorderStyle,
  WidthType, ShadingType, convertInchesToTwip, ExternalHyperlink, IRunOptions, ImageRun, LevelFormat,
} from 'docx';

type TipTapNode = {
  type: string;
  attrs?: Record<string, any>;
  content?: TipTapNode[];
  marks?: { type: string; attrs?: Record<string, any> }[];
  text?: string;
};

type Block = Paragraph | Table;
type Inline = TextRun | ExternalHyperlink | ImageRun;

/** Las listas numeradas usan una instancia propia para que cada una empiece en 1. */
interface Context { lists: number }

const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED,
};
const MAX_LIST_LEVEL = 8;

function textRuns(node: TipTapNode, base: IRunOptions = {}): Inline[] {
  return (node.content ?? []).flatMap((child): Inline[] => {
    if (child.type === 'hardBreak') return [new TextRun({ break: 1 })];
    if (child.type === 'image') return [imageRun(child)];
    if (child.type !== 'text') return textRuns(child, base);
    const mark = (type: string) => child.marks?.find((m) => m.type === type);
    const link = mark('link')?.attrs?.href;
    const run = new TextRun({
      ...base,
      text: child.text ?? '',
      ...(mark('bold') && { bold: true }),
      ...(mark('italic') && { italics: true }),
      ...(mark('underline') && { underline: {} }),
      ...(mark('strike') && { strike: true }),
      ...(mark('subscript') && { subScript: true }),
      ...(mark('superscript') && { superScript: true }),
      ...(mark('code') && { font: 'Courier New' }),
      ...(link && { style: 'Hyperlink' }),
    });
    return /^(https?:|mailto:)/i.test(link ?? '') ? [new ExternalHyperlink({ link, children: [run] })] : [run];
  });
}

const MAX_WIDTH = 600; // ancho útil de la página, en píxeles
const MAX_HEIGHT = 760;

/** Las imágenes insertadas viajan en el contenido. Las enlazadas no se descargan: queda una nota para no perderlas en silencio. */
function imageRun(node: TipTapNode): Inline {
  const { src = '', alt, title } = node.attrs ?? {};
  const image = embeddedImage(src);
  if (!image) {
    const name = alt || title || (/^https?:/i.test(src) ? src : 'sin descripción');
    return new TextRun({ text: `[Imagen que debes insertar a mano: ${name}]`, italics: true });
  }
  const scale = Math.min(1, MAX_WIDTH / image.width, MAX_HEIGHT / image.height);
  return new ImageRun({
    type: image.type,
    data: image.data,
    transformation: { width: Math.round(image.width * scale), height: Math.round(image.height * scale) },
    altText: { name: alt || 'Imagen', description: alt || '', title: title || '' },
  });
}

/** Conserva formato, varios párrafos por punto y listas dentro de listas. */
function listToDocx(list: TipTapNode, ctx: Context, level = 0): Block[] {
  const ordered = list.type === 'orderedList';
  const instance = ordered ? ++ctx.lists : 0;
  return (list.content ?? []).flatMap((item) =>
    (item.content ?? []).flatMap((child, index): Block[] => {
      if (child.type === 'bulletList' || child.type === 'orderedList') return listToDocx(child, ctx, Math.min(level + 1, MAX_LIST_LEVEL));
      if (child.type !== 'paragraph') return nodeToDocx(child, ctx);
      const marker = index > 0
        ? { indent: { left: convertInchesToTwip(0.5 * (level + 1)) } }
        : ordered ? { numbering: { reference: 'ordered-list', level, instance } } : { bullet: { level } };
      return [new Paragraph({ children: textRuns(child), spacing: { after: 60 }, ...marker })];
    }),
  );
}

function nodeToDocx(node: TipTapNode, ctx: Context): Block[] {
  switch (node.type) {
    case 'heading': {
      // La sección ya ocupa el primer nivel: sus títulos internos van debajo.
      const levels = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];
      return [new Paragraph({
        children: textRuns(node),
        heading: levels[(node.attrs?.level ?? 1) - 1] ?? HeadingLevel.HEADING_4,
        spacing: { before: 240, after: 120 },
      })];
    }
    case 'paragraph':
      return [new Paragraph({ children: textRuns(node), spacing: { after: 120 }, alignment: ALIGN[node.attrs?.textAlign] ?? AlignmentType.JUSTIFIED })];
    case 'image':
      return [new Paragraph({ children: [imageRun(node)], alignment: AlignmentType.CENTER, spacing: { after: 120 } })];
    case 'blockquote':
      return (node.content ?? []).map((child) => new Paragraph({
        children: textRuns(child, { italics: true }),
        indent: { left: convertInchesToTwip(0.5) },
        spacing: { after: 120 },
      }));
    case 'bulletList':
    case 'orderedList':
      return listToDocx(node, ctx);
    case 'codeBlock': {
      const text = node.content?.map((c) => c.text ?? '').join('') ?? '';
      return text.split('\n').map((line) => new Paragraph({
        children: [new TextRun({ text: line, font: 'Courier New', size: 18 })],
        shading: { type: ShadingType.CLEAR, fill: 'F3F4F6' },
        spacing: { after: 0 },
      }));
    }
    case 'horizontalRule':
      return [new Paragraph({
        border: { bottom: { color: 'CCCCCC', style: BorderStyle.SINGLE, size: 6 } },
        spacing: { before: 120, after: 120 },
      })];
    case 'table': {
      const rows = (node.content ?? []).map((row) => new TableRow({
        children: (row.content ?? []).map((cell) => {
          const blocks = (cell.content ?? []).flatMap((n) => nodeToDocx(n, ctx));
          return new TableCell({
            children: blocks.length ? blocks : [new Paragraph({})],
            columnSpan: cell.attrs?.colspan ?? 1,
            rowSpan: cell.attrs?.rowspan ?? 1,
            shading: cell.type === 'tableHeader' ? { type: ShadingType.CLEAR, fill: 'F3F4F6' } : undefined,
          });
        }),
      }));
      if (!rows.length) return [];
      return [new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE }, margins: { top: 80, bottom: 80, left: 80, right: 80 } })];
    }
    default:
      return (node.content ?? []).flatMap((child) => nodeToDocx(child, ctx));
  }
}

/** En el orden del documento: cada sección va seguida de sus subsecciones. */
export interface ThesisSection {
  title: string;
  depth?: number;
  content: TipTapNode | null;
}

export async function buildDocx({ title, career, author }: { title: string; career?: string; author?: string }, sections: ThesisSection[]): Promise<Buffer> {
  const children: Block[] = [
    new Paragraph({
      children: [new TextRun({ text: 'UNIVERSIDAD NACIONAL PEDRO HENRÍQUEZ UREÑA', bold: true, size: 24 })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
    }),
    new Paragraph({
      children: [new TextRun({ text: career ?? '', size: 22 })],
      alignment: AlignmentType.CENTER,
      spacing: { after: 480 },
    }),
    new Paragraph({
      children: [new TextRun({ text: title, bold: true, size: 32 })],
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 960 },
    }),
    new Paragraph({ children: [new TextRun({ text: author ?? '', size: 24 })], alignment: AlignmentType.CENTER }),
  ];

  const ctx: Context = { lists: 0 };
  const titles = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
  for (const { title: name, depth = 0, content } of sections) {
    children.push(new Paragraph({
      text: name,
      heading: titles[depth] ?? HeadingLevel.HEADING_4,
      pageBreakBefore: depth === 0,
      spacing: { before: depth ? 240 : 0, after: 240 },
    }));
    if (content) children.push(...nodeToDocx(content, ctx));
  }

  const doc = new Document({
    numbering: {
      config: [{
        reference: 'ordered-list',
        levels: Array.from({ length: MAX_LIST_LEVEL + 1 }, (_, level) => ({
          level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START,
          style: { paragraph: { indent: { left: convertInchesToTwip(0.5 * (level + 1)), hanging: convertInchesToTwip(0.25) } } },
        })),
      }],
    },
    styles: {
      default: {
        document: {
          run: { font: 'Times New Roman', size: 24 },
          paragraph: { spacing: { line: 480 } },
        },
      },
    },
    sections: [{
      properties: {
        page: {
          margin: {
            top: convertInchesToTwip(1),
            right: convertInchesToTwip(1),
            bottom: convertInchesToTwip(1),
            left: convertInchesToTwip(1.5),
          },
        },
      },
      children,
    }],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
