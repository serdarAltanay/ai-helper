// Testler için elle PDF üretici: Helvetica, sıkıştırmasız içerik akışı, isteğe bağlı yer imleri.

export interface OutlineSpec {
  title: string;
  page: number;
  children?: OutlineSpec[];
}

const esc = (s: string) => s.replace(/[\\()]/g, (m) => '\\' + m);

export function makePdf(pages: { lines: string[]; big?: string }[], outline: OutlineSpec[] = []): Buffer {
  const objs: string[] = [];
  const reserve = () => {
    objs.push('');
    return objs.length;
  };
  const set = (id: number, s: string) => {
    objs[id - 1] = s;
  };

  const catalog = reserve();
  const pagesId = reserve();
  const font = reserve();
  set(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pageIds: number[] = [];
  for (const p of pages) {
    const ops = ['BT', '72 760 Td'];
    if (p.big) ops.push('/F1 20 Tf', '24 TL', `(${esc(p.big)}) Tj T*`);
    ops.push('/F1 11 Tf', '14 TL');
    for (const l of p.lines) ops.push(l ? `(${esc(l)}) Tj T*` : 'T* T*');
    ops.push('ET');
    const stream = ops.join('\n');
    const content = reserve();
    set(content, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const page = reserve();
    set(page, `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`);
    pageIds.push(page);
  }
  set(pagesId, `<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${pages.length} >>`);

  let outlinesRef = '';
  if (outline.length) {
    const root = reserve();
    const build = (items: OutlineSpec[], parent: number): number[] => {
      const ids = items.map(() => reserve());
      items.forEach((it, i) => {
        const kids = it.children?.length ? build(it.children, ids[i]!) : [];
        const parts = [
          `/Title (${esc(it.title)})`,
          `/Parent ${parent} 0 R`,
          `/Dest [${pageIds[it.page - 1]} 0 R /XYZ 0 792 0]`,
          i > 0 ? `/Prev ${ids[i - 1]} 0 R` : '',
          i < ids.length - 1 ? `/Next ${ids[i + 1]} 0 R` : '',
          kids.length ? `/First ${kids[0]} 0 R /Last ${kids[kids.length - 1]} 0 R /Count ${kids.length}` : '',
        ];
        set(ids[i]!, `<< ${parts.filter(Boolean).join(' ')} >>`);
      });
      return ids;
    };
    const top = build(outline, root);
    set(root, `<< /Type /Outlines /First ${top[0]} 0 R /Last ${top[top.length - 1]} 0 R /Count ${top.length} >>`);
    outlinesRef = ` /Outlines ${root} 0 R /PageMode /UseOutlines`;
  }
  set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R${outlinesRef} >>`);

  let out = '%PDF-1.4\n';
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** En küçük geçerli XLSX: paylaşılan metin, satır içi metin ve sayı hücreleri. */
export function xlsxParts(): { name: string; data: string }[] {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return [
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0"?><workbook xmlns="${ns}" xmlns:r="${rns}"><sheets><sheet name="Registerlar" sheetId="1" r:id="rId1"/><sheet name="Boş" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    },
    {
      name: 'xl/sharedStrings.xml',
      data: `<?xml version="1.0"?><sst xmlns="${ns}"><si><t>Ad</t></si><si><t>Adres</t></si><si><r><t>Açık</t></r><r><t>lama</t></r></si><si><t>USART_CR1</t></si></sst>`,
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data:
        `<?xml version="1.0"?><worksheet xmlns="${ns}"><sheetData>` +
        '<row r="1"><c r="B1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c></row>' +
        '<row r="3"><c r="B3" t="s"><v>3</v></c><c r="C3" t="inlineStr"><is><t>0x4001100C</t></is></c><c r="D3" t="str"><v>UE | TE &amp; RE</v></c></row>' +
        '<row r="4"><c r="B4" t="inlineStr"><is><t>BRR</t></is></c><c r="C4"><v>8</v></c><c r="D4" t="b"><v>1</v></c></row>' +
        '</sheetData></worksheet>',
    },
    { name: 'xl/worksheets/sheet2.xml', data: `<?xml version="1.0"?><worksheet xmlns="${ns}"><sheetData/></worksheet>` },
  ];
}
