import {
  Schema,
  type Node as PmNode,
  type Mark as PmMark,
  type NodeSpec,
  type MarkSpec,
} from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import type { ManuscriptDocument, ManuscriptMark, ManuscriptNode } from '@ucs/contracts';
import { sanitizeLinkHref } from '@ucs/domain';

const pmTableNodes = tableNodes({
  tableGroup: 'block',
  cellContent: 'block+',
  cellAttributes: {},
});

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'block+',
  },
  paragraph: {
    content: 'inline*',
    group: 'block',
    parseDOM: [{ tag: 'p' }],
    toDOM() {
      return ['p', 0];
    },
  },
  heading: {
    attrs: { level: { default: 1 } },
    content: 'inline*',
    group: 'block',
    defining: true,
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      attrs: { level },
    })),
    toDOM(node) {
      return [`h${node.attrs['level'] as number}`, 0];
    },
  },
  blockquote: {
    content: 'block+',
    group: 'block',
    defining: true,
    parseDOM: [{ tag: 'blockquote' }],
    toDOM() {
      return ['blockquote', 0];
    },
  },
  bullet_list: {
    content: 'list_item+',
    group: 'block',
    parseDOM: [{ tag: 'ul' }],
    toDOM() {
      return ['ul', 0];
    },
  },
  ordered_list: {
    attrs: { order: { default: 1 } },
    content: 'list_item+',
    group: 'block',
    parseDOM: [{ tag: 'ol' }],
    toDOM() {
      return ['ol', 0];
    },
  },
  list_item: {
    content: 'paragraph block*',
    defining: true,
    parseDOM: [{ tag: 'li' }],
    toDOM() {
      return ['li', 0];
    },
  },
  code_block: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    attrs: { language: { default: '' } },
    parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
    toDOM() {
      return ['pre', ['code', 0]];
    },
  },
  horizontal_rule: {
    group: 'block',
    parseDOM: [{ tag: 'hr' }],
    toDOM() {
      return ['hr'];
    },
  },
  image: {
    group: 'block',
    atom: true,
    draggable: true,
    attrs: {
      assetId: { default: '' },
      src: { default: '' },
      alt: { default: '' },
      caption: { default: '' },
    },
    parseDOM: [
      {
        tag: 'figure[data-ucs-image]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            assetId: el.dataset['assetId'] ?? '',
            src: el.dataset['src'] ?? '',
            alt: el.dataset['alt'] ?? '',
            caption: el.dataset['caption'] ?? '',
          };
        },
      },
    ],
    toDOM(node) {
      const assetId = String(node.attrs['assetId'] ?? '');
      const src = String(node.attrs['src'] ?? '');
      const alt = String(node.attrs['alt'] ?? '');
      const caption = String(node.attrs['caption'] ?? '');
      return [
        'figure',
        {
          class: 'ucs-editor-figure',
          'data-ucs-image': 'true',
          'data-asset-id': assetId,
          'data-src': src,
          'data-alt': alt,
          'data-caption': caption,
        },
        src
          ? ['img', { src, alt, class: 'ucs-editor-figure__img' }]
          : [
              'div',
              { class: 'ucs-editor-figure__placeholder' },
              `Image: ${alt || assetId || 'unresolved'}`,
            ],
        ...(caption ? [['figcaption', { class: 'ucs-editor-figure__caption' }, caption]] : []),
      ];
    },
  },
  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM() {
      return ['br'];
    },
  },
  text: {
    group: 'inline',
  },
  ...pmTableNodes,
};

const marks: Record<string, MarkSpec> = {
  strong: {
    parseDOM: [{ tag: 'strong' }, { tag: 'b' }],
    toDOM() {
      return ['strong', 0];
    },
  },
  em: {
    parseDOM: [{ tag: 'em' }, { tag: 'i' }],
    toDOM() {
      return ['em', 0];
    },
  },
  code: {
    parseDOM: [{ tag: 'code' }],
    toDOM() {
      return ['code', 0];
    },
  },
  underline: {
    parseDOM: [{ tag: 'u' }],
    toDOM() {
      return ['u', 0];
    },
  },
  strike: {
    parseDOM: [{ tag: 's' }, { tag: 'del' }],
    toDOM() {
      return ['s', 0];
    },
  },
  link: {
    attrs: {
      href: {},
      title: { default: null },
    },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            href: el.getAttribute('href'),
            title: el.getAttribute('title'),
          };
        },
      },
    ],
    toDOM(mark) {
      const safeHref = sanitizeLinkHref(String(mark.attrs['href'] ?? ''));
      return [
        'a',
        {
          ...(safeHref ? { href: safeHref } : {}),
          title: (mark.attrs['title'] as string | null) ?? undefined,
          rel: 'noopener noreferrer',
        },
        0,
      ];
    },
  },
  commentAnchor: {
    attrs: {
      threadId: { default: '' },
    },
    inclusive: false,
    excludes: '',
    parseDOM: [
      {
        tag: 'span[data-thread-id]',
        getAttrs(dom) {
          return { threadId: (dom as HTMLElement).dataset['threadId'] ?? '' };
        },
      },
    ],
    toDOM(mark) {
      return [
        'span',
        {
          class: 'ucs-pm-comment-anchor',
          'data-thread-id': String(mark.attrs['threadId'] ?? ''),
        },
        0,
      ];
    },
  },
  suggestionInsert: {
    attrs: {
      suggestionId: { default: '' },
      authorName: { default: '' },
    },
    inclusive: true,
    excludes: 'suggestionDelete',
    parseDOM: [
      {
        tag: 'ins[data-suggestion-id]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            suggestionId: el.dataset['suggestionId'] ?? '',
            authorName: el.dataset['author'] ?? '',
          };
        },
      },
    ],
    toDOM(mark) {
      return [
        'ins',
        {
          class: 'ucs-pm-sug-insert',
          'data-suggestion-id': String(mark.attrs['suggestionId'] ?? ''),
          'data-author': String(mark.attrs['authorName'] ?? ''),
          title: `Suggested insertion${mark.attrs['authorName'] ? ` by ${String(mark.attrs['authorName'])}` : ''}`,
        },
        0,
      ];
    },
  },
  suggestionDelete: {
    attrs: {
      suggestionId: { default: '' },
      authorName: { default: '' },
    },
    inclusive: false,
    excludes: 'suggestionInsert',
    parseDOM: [
      {
        tag: 'del[data-suggestion-id]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            suggestionId: el.dataset['suggestionId'] ?? '',
            authorName: el.dataset['author'] ?? '',
          };
        },
      },
    ],
    toDOM(mark) {
      return [
        'del',
        {
          class: 'ucs-pm-sug-delete',
          'data-suggestion-id': String(mark.attrs['suggestionId'] ?? ''),
          'data-author': String(mark.attrs['authorName'] ?? ''),
          title: `Suggested deletion${mark.attrs['authorName'] ? ` by ${String(mark.attrs['authorName'])}` : ''}`,
        },
        0,
      ];
    },
  },
  citation: {
    attrs: {
      sourceId: { default: '' },
      label: { default: '' },
    },
    inclusive: false,
    parseDOM: [
      {
        tag: 'span[data-citation-source-id]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            sourceId: el.dataset['citationSourceId'] ?? '',
            label: el.dataset['citationLabel'] ?? '',
          };
        },
      },
    ],
    toDOM(mark) {
      return [
        'span',
        {
          class: 'ucs-pm-citation',
          'data-citation-source-id': String(mark.attrs['sourceId'] ?? ''),
          'data-citation-label': String(mark.attrs['label'] ?? ''),
          title: String(mark.attrs['label'] ?? 'Citation'),
        },
        0,
      ];
    },
  },
};

export const manuscriptSchema = new Schema({ nodes, marks });

// ============================================================================
// Bidirectional Adapter: Canonical ManuscriptDocument <-> ProseMirror Node (ADR-003)
// ============================================================================

function canonicalMarkToPm(mark: ManuscriptMark): PmMark | null {
  switch (mark.type) {
    case 'strong':
      return manuscriptSchema.marks['strong']!.create();
    case 'em':
      return manuscriptSchema.marks['em']!.create();
    case 'code':
      return manuscriptSchema.marks['code']!.create();
    case 'underline':
      return manuscriptSchema.marks['underline']!.create();
    case 'strike':
      return manuscriptSchema.marks['strike']!.create();
    case 'link': {
      const safeHref = sanitizeLinkHref(mark.href);
      if (!safeHref) return null;
      return manuscriptSchema.marks['link']!.create({
        href: safeHref,
        title: mark.title ?? null,
      });
    }
    case 'commentAnchor':
      return manuscriptSchema.marks['commentAnchor']!.create({
        threadId: mark.threadId,
      });
    case 'suggestionInsert':
      return manuscriptSchema.marks['suggestionInsert']!.create({
        suggestionId: mark.suggestionId,
        authorName: mark.authorName ?? '',
      });
    case 'suggestionDelete':
      return manuscriptSchema.marks['suggestionDelete']!.create({
        suggestionId: mark.suggestionId,
        authorName: mark.authorName ?? '',
      });
    case 'citation':
      return manuscriptSchema.marks['citation']!.create({
        sourceId: mark.sourceId,
        label: mark.label ?? '',
      });
    default:
      return null;
  }
}

function canonicalNodeToPm(
  node: ManuscriptNode,
  assetDataUrls: Map<string, string>,
): PmNode | null {
  switch (node.type) {
    case 'text': {
      const text = node.text ?? '';
      if (!text) return null;
      const pmMarks = (node.marks ?? [])
        .map(canonicalMarkToPm)
        .filter((m): m is PmMark => m !== null);
      return manuscriptSchema.text(text, pmMarks);
    }
    case 'hardBreak':
      return manuscriptSchema.nodes['hard_break']!.create();
    case 'horizontalRule':
      return manuscriptSchema.nodes['horizontal_rule']!.create();
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] ?? 1)));
      const children = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      return manuscriptSchema.nodes['heading']!.create({ level }, children);
    }
    case 'paragraph': {
      const children = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      return manuscriptSchema.nodes['paragraph']!.create(null, children);
    }
    case 'blockquote': {
      const children = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      return manuscriptSchema.nodes['blockquote']!.create(
        null,
        children.length > 0 ? children : [manuscriptSchema.nodes['paragraph']!.create()],
      );
    }
    case 'bulletList': {
      const children = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      if (children.length === 0) return null;
      return manuscriptSchema.nodes['bullet_list']!.create(null, children);
    }
    case 'orderedList': {
      const children = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      if (children.length === 0) return null;
      return manuscriptSchema.nodes['ordered_list']!.create(null, children);
    }
    case 'listItem': {
      const children = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      return manuscriptSchema.nodes['list_item']!.create(
        null,
        children.length > 0 ? children : [manuscriptSchema.nodes['paragraph']!.create()],
      );
    }
    case 'codeBlock': {
      const rawText = (node.content ?? []).map((c) => c.text ?? '').join('');
      const language = typeof node.attrs?.['language'] === 'string' ? node.attrs['language'] : '';
      return manuscriptSchema.nodes['code_block']!.create(
        { language },
        rawText ? [manuscriptSchema.text(rawText)] : [],
      );
    }
    case 'image': {
      const assetId = typeof node.attrs?.['assetId'] === 'string' ? node.attrs['assetId'] : '';
      const resolvedSrc =
        (assetId && assetDataUrls.get(assetId)) ||
        (typeof node.attrs?.['src'] === 'string' ? node.attrs['src'] : '');
      return manuscriptSchema.nodes['image']!.create({
        assetId,
        src: resolvedSrc,
        alt: typeof node.attrs?.['alt'] === 'string' ? node.attrs['alt'] : '',
        caption: typeof node.attrs?.['caption'] === 'string' ? node.attrs['caption'] : '',
      });
    }
    case 'table': {
      const rows = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      if (rows.length === 0) return null;
      return manuscriptSchema.nodes['table']!.create(null, rows);
    }
    case 'tableRow': {
      const cells = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      if (cells.length === 0) return null;
      return manuscriptSchema.nodes['table_row']!.create(null, cells);
    }
    case 'tableHeader': {
      const blocks = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      return manuscriptSchema.nodes['table_header']!.create(
        null,
        blocks.length > 0 ? blocks : [manuscriptSchema.nodes['paragraph']!.create()],
      );
    }
    case 'tableCell': {
      const blocks = (node.content ?? [])
        .map((c) => canonicalNodeToPm(c, assetDataUrls))
        .filter((n): n is PmNode => n !== null);
      return manuscriptSchema.nodes['table_cell']!.create(
        null,
        blocks.length > 0 ? blocks : [manuscriptSchema.nodes['paragraph']!.create()],
      );
    }
    default:
      return null;
  }
}

export function manuscriptToPmDoc(
  doc: ManuscriptDocument,
  assetDataUrls: Map<string, string>,
): PmNode {
  const blocks = doc.content
    .map((node) => canonicalNodeToPm(node, assetDataUrls))
    .filter((n): n is PmNode => n !== null);
  return manuscriptSchema.nodes['doc']!.create(
    null,
    blocks.length > 0 ? blocks : [manuscriptSchema.nodes['paragraph']!.create()],
  );
}

function pmMarkToCanonical(mark: PmMark): ManuscriptMark | null {
  switch (mark.type.name) {
    case 'strong':
      return { type: 'strong' };
    case 'em':
      return { type: 'em' };
    case 'code':
      return { type: 'code' };
    case 'underline':
      return { type: 'underline' };
    case 'strike':
      return { type: 'strike' };
    case 'link': {
      const safeHref = sanitizeLinkHref(String(mark.attrs['href'] ?? ''));
      if (!safeHref) return null;
      const title = mark.attrs['title'] ? String(mark.attrs['title']) : undefined;
      return { type: 'link', href: safeHref, ...(title ? { title } : {}) };
    }
    case 'commentAnchor': {
      const threadId = String(mark.attrs['threadId'] ?? '').trim();
      return threadId ? { type: 'commentAnchor', threadId } : null;
    }
    case 'suggestionInsert': {
      const suggestionId = String(mark.attrs['suggestionId'] ?? '').trim();
      const authorName = mark.attrs['authorName'] ? String(mark.attrs['authorName']) : undefined;
      return suggestionId
        ? { type: 'suggestionInsert', suggestionId, ...(authorName ? { authorName } : {}) }
        : null;
    }
    case 'suggestionDelete': {
      const suggestionId = String(mark.attrs['suggestionId'] ?? '').trim();
      const authorName = mark.attrs['authorName'] ? String(mark.attrs['authorName']) : undefined;
      return suggestionId
        ? { type: 'suggestionDelete', suggestionId, ...(authorName ? { authorName } : {}) }
        : null;
    }
    case 'citation': {
      const sourceId = String(mark.attrs['sourceId'] ?? '').trim();
      const label = mark.attrs['label'] ? String(mark.attrs['label']) : undefined;
      return sourceId ? { type: 'citation', sourceId, ...(label ? { label } : {}) } : null;
    }
    default:
      return null;
  }
}

function pmNodeToCanonical(node: PmNode): ManuscriptNode {
  const children: ManuscriptNode[] = [];
  node.forEach((child) => {
    children.push(pmNodeToCanonical(child));
  });

  switch (node.type.name) {
    case 'text': {
      const marksList = node.marks
        .map(pmMarkToCanonical)
        .filter((m): m is ManuscriptMark => m !== null);
      return {
        type: 'text',
        text: node.text ?? '',
        ...(marksList.length > 0 ? { marks: marksList } : {}),
      };
    }
    case 'hard_break':
      return { type: 'hardBreak' };
    case 'horizontal_rule':
      return { type: 'horizontalRule' };
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: Number(node.attrs['level'] ?? 1) },
        content: children,
      };
    case 'paragraph':
      return { type: 'paragraph', content: children };
    case 'blockquote':
      return { type: 'blockquote', content: children };
    case 'bullet_list':
      return { type: 'bulletList', content: children };
    case 'ordered_list':
      return { type: 'orderedList', content: children };
    case 'list_item':
      return { type: 'listItem', content: children };
    case 'code_block':
      return {
        type: 'codeBlock',
        ...(node.attrs['language'] ? { attrs: { language: String(node.attrs['language']) } } : {}),
        content: children,
      };
    case 'image': {
      const assetId = String(node.attrs['assetId'] ?? '');
      const alt = String(node.attrs['alt'] ?? '');
      const caption = String(node.attrs['caption'] ?? '');
      // Do NOT persist base64 data: URLs inside canonical JSON — store stable assetId!
      const rawSrc = String(node.attrs['src'] ?? '');
      const src = rawSrc.startsWith('data:') ? '' : rawSrc;
      return {
        type: 'image',
        attrs: {
          ...(assetId ? { assetId } : {}),
          ...(src ? { src } : {}),
          ...(alt ? { alt } : {}),
          ...(caption ? { caption } : {}),
        },
      };
    }
    case 'table':
      return { type: 'table', content: children };
    case 'table_row':
      return { type: 'tableRow', content: children };
    case 'table_header':
      return { type: 'tableHeader', content: children };
    case 'table_cell':
      return { type: 'tableCell', content: children };
    default:
      return { type: 'paragraph', content: children };
  }
}

export function pmDocToManuscript(pmDoc: PmNode): ManuscriptDocument {
  const blocks: ManuscriptNode[] = [];
  pmDoc.forEach((child) => {
    blocks.push(pmNodeToCanonical(child));
  });
  return {
    schemaVersion: 1,
    type: 'doc',
    content: blocks.length > 0 ? blocks : [{ type: 'paragraph', content: [] }],
  };
}
