import {
  AlignmentType,
  BorderStyle,
  Document,
  HeightRule,
  ImageRun,
  LineRuleType,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TabStopType,
  Tab,
  TextRun,
  VerticalAlign,
  VerticalMergeType,
  WidthType,
  convertMillimetersToTwip,
} from "docx";
import JSZip from "jszip";
import { saveBlob } from "./save";
import type { AppSettings, DocumentSet } from "../../types";
import { assetUrl } from "../../components/ui";
import { personFullName } from "../../data/defaults";
import {
  getDocumentShifts,
  getForm1Rows,
  getSetExchangeSettings,
  getSetExchanges,
  getSetPerson,
  getSetShift,
  memoBodyText,
  orderBodyOf,
  orderClosingOf,
} from "../selectors";
import {
  formatDateDoc,
  formatDateDocFull,
  formatDateDocOrderIssued,
  formatOrderNumber,
  formatTimeDoc,
  formatTimeHeaderDoc,
  parseIsoDate,
  THAI_MONTHS,
  toThaiDigits,
} from "../thai";

const FONT = "TH SarabunIT๙";
const BODY_SIZE = 32; // 16pt
const TABLE_SIZE = 32; // 16pt

const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const cellBorders = {
  top: thinBorder,
  bottom: thinBorder,
  left: thinBorder,
  right: thinBorder,
};

async function loadImage(path: string): Promise<Uint8Array> {
  const response = await fetch(assetUrl(path));
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

// Word only applies Thai dictionary line-breaking and its Thai justification
// when text runs are flagged as complex script (<w:cs/>). The docx builder has
// no option for that flag, so add it to every text run after packing.
async function markRunsAsComplexScript(blob: Blob): Promise<Blob> {
  const zip = await JSZip.loadAsync(blob);
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) return blob;
  const xml = await documentFile.async("string");
  const patched = xml.replace(
    /<w:r>((?:(?!<\/w:r>)[\s\S])*?)<\/w:r>/g,
    (whole, inner: string) => {
      if (!/<w:t[\s>]/.test(inner)) return whole;
      if (/<w:rPr>[\s\S]*?<\/w:rPr>/.test(inner)) {
        if (/<w:cs\b/.test(inner)) return whole;
        return `<w:r>${inner.replace("</w:rPr>", "<w:cs/></w:rPr>")}</w:r>`;
      }
      return `<w:r><w:rPr><w:cs/></w:rPr>${inner}</w:r>`;
    },
  );
  if (patched === xml) return blob;
  zip.file("word/document.xml", patched);
  return zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

function run(text: string, options: { bold?: boolean; size?: number } = {}) {
  return new TextRun({
    text,
    font: FONT,
    size: options.size ?? BODY_SIZE,
    bold: options.bold,
  });
}

function paragraph(
  text: string,
  options: {
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
    bold?: boolean;
    size?: number;
    indentFirstLine?: boolean;
    indentFirstLineMm?: number;
    indentLeftMm?: number;
    spacingAfter?: number;
    spacingBefore?: number;
    line?: number;
    rightIndent?: number;
    keepNext?: boolean;
  } = {},
) {
  return new Paragraph({
    alignment: options.alignment,
    keepNext: options.keepNext,
    spacing: {
      before: options.spacingBefore ? options.spacingBefore * 20 : undefined,
      after: options.spacingAfter ?? 0,
      line: options.line ?? 276,
    },
    indent: options.indentFirstLineMm
      ? { firstLine: convertMillimetersToTwip(options.indentFirstLineMm) }
      : options.indentFirstLine
        ? { firstLine: convertMillimetersToTwip(25) }
        : options.indentLeftMm
          ? { left: convertMillimetersToTwip(options.indentLeftMm) }
          : options.rightIndent
            ? { right: convertMillimetersToTwip(options.rightIndent) }
            : undefined,
    children: text.split("\n").map(
      (line, index) =>
        new TextRun({
          text: line,
          font: FONT,
          size: options.size ?? BODY_SIZE,
          bold: options.bold,
          break: index > 0 ? 1 : undefined,
        }),
    ),
  });
}

function cell(
  text: string,
  options: {
    width?: number;
    bold?: boolean;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
    verticalMerge?: (typeof VerticalMergeType)[keyof typeof VerticalMergeType];
    columnSpan?: number;
    shading?: string;
    size?: number;
  } = {},
) {
  return new TableCell({
    width: options.width
      ? { size: options.width, type: WidthType.DXA }
      : undefined,
    verticalAlign: VerticalAlign.CENTER,
    verticalMerge: options.verticalMerge,
    columnSpan: options.columnSpan,
    shading: options.shading ? { fill: options.shading } : undefined,
    margins: { top: 30, bottom: 30, left: 80, right: 80 },
    borders: cellBorders,
    children: [
      new Paragraph({
        alignment: options.alignment ?? AlignmentType.LEFT,
        spacing: { after: 0, line: 240 },
        children: [
          run(text || " ", {
            bold: options.bold,
            size: options.size ?? TABLE_SIZE,
          }),
        ],
      }),
    ],
  });
}

function orderRowCount(row: ReturnType<typeof getForm1Rows>[number]): number {
  return Math.max(1, ...row.cells.map((entry) => entry.names.length));
}

export async function buildOrderDocx(set: DocumentSet, settings: AppSettings) {
  const garuda = await loadImage("garuda.png");
  const rows = getForm1Rows(set, settings);
  const shifts = getDocumentShifts(set, settings);
  const director = set.signatories.director;
  const tableWidth = 9242;
  const dateWidth = 3012;
  const shiftWidth = Math.floor((tableWidth - dateWidth) / Math.max(shifts.length, 1));
  const orderNumber = set.orderNumber.trim()
    ? formatOrderNumber(set.orderNumber, set.year)
    : `          /${toThaiDigits(set.year)}`;

  const makeTable = (pageRows: ReturnType<typeof getForm1Rows>) => {
    const tableRows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        height: { value: convertMillimetersToTwip(8.5), rule: HeightRule.EXACT },
        children: [
          cell("วัน เดือน ปี", {
            width: dateWidth,
            bold: false,
            alignment: AlignmentType.CENTER,
          }),
          ...shifts.map((shift) =>
            cell(formatTimeHeaderDoc(shift.start, shift.end), {
              width: shiftWidth,
              bold: false,
              alignment: AlignmentType.CENTER,
            }),
          ),
        ],
      }),
    ];

    if (pageRows.length === 0) {
      tableRows.push(
        new TableRow({
          children: [
            cell("ยังไม่ได้กำหนดตารางเวร", {
              columnSpan: shifts.length + 1,
              alignment: AlignmentType.CENTER,
            }),
          ],
        }),
      );
    } else {
      for (const row of pageRows) {
        const height = orderRowCount(row);
        for (let index = 0; index < height; index += 1) {
          tableRows.push(
            new TableRow({
              height: { value: convertMillimetersToTwip(6.2), rule: HeightRule.EXACT },
              children: [
                cell(index === 0 ? formatDateDoc(row.date) : "", {
                  width: dateWidth,
                  alignment: AlignmentType.CENTER,
                  verticalMerge:
                    index === 0 ? VerticalMergeType.RESTART : VerticalMergeType.CONTINUE,
                }),
                ...row.cells.map((entry) =>
                  cell(entry.names[index] ?? "", {
                    width: shiftWidth,
                    alignment: AlignmentType.CENTER,
                  }),
                ),
              ],
            }),
          );
        }
      }
    }

    return new Table({
      width: { size: tableWidth, type: WidthType.DXA },
      columnWidths: [dateWidth, ...shifts.map(() => shiftWidth)],
      rows: tableRows,
    });
  };

  const children: (Paragraph | Table)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 40 },
      children: [
        new ImageRun({
          type: "png",
          data: garuda,
          transformation: { width: 85, height: 85 },
        }),
      ],
    }),
    paragraph(`คำสั่ง${set.org.hospitalName}`, {
      alignment: AlignmentType.CENTER,
      size: 32,
    }),
    paragraph(`ที่ ${orderNumber}`, {
      alignment: AlignmentType.CENTER,
      size: 32,
    }),
    paragraph(`เรื่อง แต่งตั้งเจ้าหน้าที่ปฏิบัติงานนอกเวลาราชการ ${set.org.department}`, {
      alignment: AlignmentType.CENTER,
      size: 32,
    }),
    paragraph(set.org.groupName, { alignment: AlignmentType.CENTER, size: 32 }),
    paragraph(".....................................", {
      alignment: AlignmentType.CENTER,
      size: 32,
    }),
    new Paragraph({ spacing: { after: 60 }, children: [] }),
    paragraph(orderBodyOf(set), {
      alignment: AlignmentType.THAI_DISTRIBUTE,
      indentFirstLineMm: 25,
      spacingBefore: 6,
      line: 240,
    }),
    new Paragraph({ spacing: { after: 60 }, children: [] }),
    // Let Word paginate the table itself so it follows the page margin and
    // repeats the header row naturally on continuation pages.
    makeTable(rows),
    new Paragraph({ spacing: { after: 60 }, children: [] }),
    paragraph(orderClosingOf(set), {
      alignment: AlignmentType.THAI_DISTRIBUTE,
      indentFirstLineMm: 25,
      line: 240,
    }),
    new Paragraph({ spacing: { after: 100 }, children: [] }),
    paragraph(`สั่ง   ณ   วันที่    ${formatDateDocOrderIssued(set.issueDate)}`, {
      indentLeftMm: 59,
    }),
    new Paragraph({ spacing: { after: 220 }, children: [] }),
    paragraph("ลงชื่อ..............................................................", {
      alignment: AlignmentType.CENTER,
    }),
    paragraph(`(${director.name})`, { alignment: AlignmentType.CENTER }),
    ...director.position
      .split("\n")
      .filter(Boolean)
      .map((line) => paragraph(line, { alignment: AlignmentType.CENTER })),
  ];

  const doc = new Document({
    compatibility: {
      version: 12,
      applyBreakingRules: true,
    },
    styles: {
      default: {
        document: {
          run: {
            font: FONT,
            size: BODY_SIZE,
            language: { value: "en-US", eastAsia: "en-US", bidirectional: "th-TH" },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: convertMillimetersToTwip(210), height: convertMillimetersToTwip(297) },
            margin: {
              top: convertMillimetersToTwip(10),
              right: convertMillimetersToTwip(25.4),
              // Matches the reference "คำสั่ง" layout (30 mm bottom margin).
              bottom: 1701,
              left: convertMillimetersToTwip(25.4),
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await markRunsAsComplexScript(await Packer.toBlob(doc));
  return {
    blob,
    filename: "1 คำสั่งแต่งตั้งเจ้าหน้าที่ปฏิบัติงานนอกเวลา.docx",
  };
}

export async function exportOrderDocx(set: DocumentSet, settings: AppSettings) {
  const { blob, filename } = await buildOrderDocx(set, settings);
  return saveBlob(blob, filename);
}

export async function buildMemoDocx(set: DocumentSet, settings: AppSettings) {
  const garuda = await loadImage("garuda-small.png");
  const bodyText = set.memoBody?.trim() ? set.memoBody : memoBodyText(set, settings);
  const groupHead = set.signatories.groupHead;
  const director = set.signatories.director;
  const controller = set.signatories.controller;

  const memoNoBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const memoSolidBorder = { style: BorderStyle.SINGLE, size: 6, color: "000000" };
  const memoNoBorders = {
    top: memoNoBorder,
    bottom: memoNoBorder,
    left: memoNoBorder,
    right: memoNoBorder,
  };
  const memoUnderlineBorders = {
    ...memoNoBorders,
    bottom: memoSolidBorder,
  };
  const memoHeaderCell = (
    text: string,
    width: number,
    span: number,
    size: number,
    options: { bold?: boolean; underline?: boolean } = {},
  ) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan: span,
      verticalAlign: VerticalAlign.BOTTOM,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      borders: options.underline ? memoUnderlineBorders : memoNoBorders,
      children: [
        new Paragraph({
          spacing: { before: 0, after: 0, line: 276 },
          children: [
            new TextRun({
              text: text || " ",
              font: FONT,
              size,
              bold: options.bold,
            }),
          ],
        }),
      ],
    });
  const memoHeaderFill = (width: number, span: number) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan: span,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      borders: memoNoBorders,
      children: [
        new Paragraph({
          spacing: { before: 0, after: 0, line: 276 },
          children: [],
        }),
      ],
    });
  const memoHeader = new Table({
    width: { size: 8648, type: WidthType.DXA },
    columnWidths: [709, 789, 2488, 850, 3801, 3, 8],
    layout: TableLayoutType.FIXED,
    borders: {
      top: memoNoBorder,
      bottom: memoNoBorder,
      left: memoNoBorder,
      right: memoNoBorder,
      insideHorizontal: memoNoBorder,
      insideVertical: memoNoBorder,
    },
    rows: [
      new TableRow({
        children: [
          memoHeaderCell("ส่วนราชการ", 1498, 2, 40, { bold: true }),
          memoHeaderCell(
            `${set.org.hospitalName} ${set.org.groupName}`,
            7142,
            4,
            BODY_SIZE,
            { underline: true },
          ),
          memoHeaderFill(8, 1),
        ],
      }),
      new TableRow({
        children: [
          memoHeaderCell("ที่", 709, 1, 40, { bold: true }),
          memoHeaderCell(toThaiDigits(set.memoNumber), 3277, 2, BODY_SIZE, {
            underline: true,
          }),
          memoHeaderCell("วันที่", 850, 1, 40, { bold: true }),
          memoHeaderCell(formatDateDoc(set.issueDate), 3801, 1, BODY_SIZE, {
            underline: true,
          }),
          memoHeaderFill(11, 2),
        ],
      }),
      new TableRow({
        children: [
          memoHeaderCell("เรื่อง", 709, 1, 40, { bold: true }),
          memoHeaderCell(
            "ขออนุมัติขึ้นปฏิบัติงานนอกเวลาราชการ",
            7939,
            6,
            BODY_SIZE,
            { underline: true },
          ),
        ],
      }),
    ],
  });

  const children = [
    new Paragraph({
      spacing: { before: 520, after: 60 },
      tabStops: [{ type: TabStopType.LEFT, position: 3600 }],
      children: [
        new ImageRun({
          type: "png",
          data: garuda,
          transformation: { width: 57, height: 57 },
        }),
        new TextRun({ text: "\tบันทึกข้อความ", bold: true, font: FONT, size: 58 }),
      ],
    }),
    memoHeader,
    new Paragraph({
      spacing: { before: 120, after: 100 },
      children: [
        new TextRun({ text: "เรียน   ", bold: true, font: FONT, size: BODY_SIZE }),
        new TextRun({ text: `ผู้อำนวยการ${set.org.hospitalName}`, font: FONT, size: BODY_SIZE }),
      ],
    }),
    new Paragraph({ spacing: { after: 80 }, children: [] }),
    paragraph(bodyText, {
      alignment: AlignmentType.THAI_DISTRIBUTE,
      indentFirstLine: true,
    }),
    new Paragraph({ spacing: { after: 160 }, children: [] }),
    paragraph(`ทั้งนี้โดยมี ${controller.name} เป็นผู้ควบคุมการปฏิบัติงาน`, {
      alignment: AlignmentType.CENTER,
    }),
    new Paragraph({ spacing: { after: 380 }, children: [] }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      indent: { right: convertMillimetersToTwip(20) },
      children: [
        new TextRun({ text: "(", font: FONT, size: 36 }),
        new TextRun({ text: controller.name, font: FONT, size: BODY_SIZE }),
        new TextRun({ text: ")", font: FONT, size: 36 }),
      ],
    }),
    ...controller.position
      .split("\n")
      .filter(Boolean)
      .map((line) =>
        paragraph(line, { alignment: AlignmentType.RIGHT, rightIndent: 20 }),
      ),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { line: 276 },
      indent: { right: convertMillimetersToTwip(20) },
      children: [],
    }),
    new Paragraph({
      indent: { left: convertMillimetersToTwip(8) },
      children: [
        new TextRun({ text: "เรียน   ", bold: true, font: FONT, size: BODY_SIZE }),
        new TextRun({ text: `ผู้อำนวยการ${set.org.hospitalName}`, font: FONT, size: BODY_SIZE }),
      ],
    }),
    new Paragraph({
      indent: { left: convertMillimetersToTwip(13) },
      children: [new TextRun({ text: "- เพื่อโปรดพิจารณาอนุมัติ", font: FONT, size: BODY_SIZE })],
    }),
    new Paragraph({ children: [] }),
    new Paragraph({
      indent: { left: convertMillimetersToTwip(8) },
      children: [
        new TextRun({ text: "ลงชื่อ............................................................", font: FONT, size: BODY_SIZE }),
      ],
    }),
    new Paragraph({
      indent: { left: convertMillimetersToTwip(20) },
      children: [
        new TextRun({ text: "(", font: FONT, size: 36 }),
        new TextRun({ text: groupHead.name, font: FONT, size: BODY_SIZE }),
        new TextRun({ text: ")", font: FONT, size: 36 }),
      ],
    }),
    ...groupHead.position
      .split("\n")
      .filter(Boolean)
      .map((line) =>
        paragraph(line, { indentLeftMm: 12 }),
      ),
    new Paragraph({
      spacing: { line: 276 },
      indent: { left: convertMillimetersToTwip(12) },
      children: [],
    }),
    new Paragraph({ children: [] }),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      indent: { right: convertMillimetersToTwip(10) },
      children: [
        new TextRun({ text: "ลงชื่อ..............................................................", font: FONT, size: BODY_SIZE }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      indent: { right: 566, firstLine: 720 },
      children: [
        new TextRun({ text: " ", font: FONT, size: 36 }),
        new TextRun({
          children: [new Tab(), new Tab(), new Tab(), new Tab(), new Tab()],
          font: FONT,
          size: 36,
        }),
        new TextRun({ text: "          (", font: FONT, size: 36 }),
        new TextRun({ text: director.name, font: FONT, size: BODY_SIZE }),
        new TextRun({ text: ")", font: FONT, size: 36 }),
      ],
    }),
    ...director.position
      .split("\n")
      .filter(Boolean)
      .map((line, index, lines) =>
        index === lines.length - 1 && lines.length > 1
          ? new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { line: 276 },
              indent: { left: 4320, right: 566, firstLine: 720 },
              children: [
                new TextRun({ text: `   ${line.trim()}`, font: FONT, size: BODY_SIZE }),
              ],
            })
          : paragraph(line, { alignment: AlignmentType.RIGHT, rightIndent: 10 }),
      ),
  ];

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: FONT,
            size: BODY_SIZE,
            language: { value: "en-US", eastAsia: "en-US", bidirectional: "th-TH" },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: convertMillimetersToTwip(210), height: convertMillimetersToTwip(297) },
            margin: {
              top: convertMillimetersToTwip(6.3),
              right: convertMillimetersToTwip(20),
              bottom: convertMillimetersToTwip(10),
              left: convertMillimetersToTwip(30),
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return {
    blob,
    filename: "2 บันทึกขออนุมัติขึ้นปฏิบัติงานนอกเวลาราชการ.docx",
  };
}

export async function exportMemoDocx(set: DocumentSet, settings: AppSettings) {
  const { blob, filename } = await buildMemoDocx(set, settings);
  return saveBlob(blob, filename);
}


export async function buildExchangeFormsDocx(
  set: DocumentSet,
  settings: AppSettings,
) {
  const exchanges = getSetExchanges(set);
  const exchangeSettings = getSetExchangeSettings(set, settings);
  const approver =
    set.signatories[exchangeSettings.approverKey] ?? set.signatories.groupHead;
  const approvalText = exchangeSettings.approvalText.trim() || "อนุญาต";
  const children: (Paragraph | Table)[] = [];

  const GRID_MM = 1;
  const CONTENT_MM = 162;
  const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const noBorders = {
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder,
  };
  const dottedBorder = { style: BorderStyle.DOTTED, size: 12, color: "000000" };
  const tableNoBorders = {
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder,
    insideHorizontal: noBorder,
    insideVertical: noBorder,
  };
  type Align = (typeof AlignmentType)[keyof typeof AlignmentType];
  type Segment = {
    text?: string;
    span: number;
    dotted?: boolean;
    alignment?: Align;
    size?: number;
    bold?: boolean;
    line?: number;
  };

  const dateParts = (iso: string) => {
    const date = parseIsoDate(iso);
    return {
      day: toThaiDigits(date.getDate()),
      month: THAI_MONTHS[date.getMonth()],
      year: toThaiDigits(date.getFullYear() + 543),
    };
  };

  const textParagraph = (
    text: string,
    options: { alignment?: Align; size?: number; bold?: boolean; line?: number } = {},
  ) =>
    new Paragraph({
      alignment: options.alignment,
      spacing: {
        before: 0,
        after: 0,
        line: options.line ?? 480,
        lineRule: LineRuleType.EXACT,
      },
      children: [
        new TextRun({
          text: text || " ",
          font: FONT,
          size: options.size ?? BODY_SIZE,
          bold: options.bold,
        }),
      ],
    });

  const makeCell = (segment: Segment) =>
    new TableCell({
      width: {
        size: convertMillimetersToTwip(segment.span * GRID_MM),
        type: WidthType.DXA,
      },
      columnSpan: segment.span,
      verticalAlign: VerticalAlign.BOTTOM,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      borders: segment.dotted
        ? { ...noBorders, bottom: dottedBorder }
        : noBorders,
      children: [
        textParagraph(segment.text ?? "", {
          alignment:
            segment.alignment ??
            (segment.dotted ? AlignmentType.CENTER : AlignmentType.LEFT),
          size: segment.size,
          bold: segment.bold,
          line: segment.line,
        }),
      ],
    });

  const makeRow = (segments: Segment[], height = 480) => {
    const total = segments.reduce((sum, segment) => sum + segment.span, 0);
    if (total !== CONTENT_MM) {
      throw new Error(`exchange row width ${total}mm`);
    }
    return new TableRow({
      height: { value: height, rule: HeightRule.ATLEAST },
      children: segments.map(makeCell),
    });
  };

  const blankRow = () => makeRow([{ text: "", span: CONTENT_MM }]);

  exchanges.forEach((exchange, index) => {
    const original = getSetPerson(set, settings, exchange.staffId);
    const replacement = exchange.replacementStaffId
      ? getSetPerson(set, settings, exchange.replacementStaffId)
      : undefined;
    const shift = getSetShift(set, settings, exchange.shiftId);
    const originalName = original ? personFullName(original) : "-";
    const originalPosition = original
      ? original.position.split("\n").join(" ")
      : "-";
    const replacementName = replacement ? personFullName(replacement) : "-";
    const replacementPosition = replacement
      ? replacement.position.split("\n").join(" ")
      : "-";
    const requestDate = dateParts(exchange.requestDate);
    const approvalDate = exchange.approvalDate
      ? dateParts(exchange.approvalDate)
      : null;
    const exchangeDate = dateParts(exchange.date);
    const approverPosition = approver.position
      .split("\n")
      .filter(Boolean);
    if (approverPosition.length === 0) approverPosition.push("");

    const rows: TableRow[] = [
      makeRow([
        { text: "", span: 99 },
        { text: "วันที่", span: 7 },
        { text: requestDate.day, span: 8, dotted: true },
        { text: "เดือน", span: 9 },
        { text: requestDate.month, span: 19, dotted: true },
        { text: "พ.ศ.", span: 7 },
        { text: requestDate.year, span: 13, dotted: true },
      ]),
      makeRow([
        { text: "เรื่อง", span: 15 },
        { text: "ขอแลกเปลี่ยนเวรปฏิบัติงาน", span: 147 },
      ]),
      makeRow([
        { text: "เรียน", span: 15 },
        { text: `ผู้อำนวยการ${set.org.hospitalName}`, span: 147 },
      ]),
      makeRow([
        { text: "", span: 13 },
        { text: "ข้าพเจ้า", span: 12 },
        { text: originalName, span: 58, dotted: true },
        { text: "ตำแหน่ง", span: 14 },
        { text: originalPosition, span: 65, dotted: true },
      ]),
      makeRow([
        { text: "ขอแลกเปลี่ยนเวรจาก วันที่", span: 40 },
        { text: exchangeDate.day, span: 6, dotted: true },
        { text: "เดือน", span: 10 },
        { text: exchangeDate.month, span: 19, dotted: true },
        { text: "พ.ศ.", span: 7 },
        { text: exchangeDate.year, span: 16, dotted: true },
        { text: "เวลา", span: 9 },
        {
          text: shift ? formatTimeDoc(shift.start) : "",
          span: 18,
          dotted: true,
        },
        { text: "น. ถึง", span: 9 },
        {
          text: shift ? formatTimeDoc(shift.end) : "",
          span: 23,
          dotted: true,
        },
        { text: "น.", span: 4 },
        { text: "", span: 1 },
      ]),
      makeRow([
        { text: "เนื่องจาก", span: 14 },
        { text: exchange.reason.trim(), span: 148, dotted: true },
      ]),
      makeRow([
        { text: "โดยมอบให้", span: 17 },
        { text: replacementName, span: 58, dotted: true },
        { text: "ตำแหน่ง", span: 14 },
        { text: replacementPosition, span: 73, dotted: true },
      ]),
      makeRow([
        { text: "ปฏิบัติงานแทนในเวรตามวันและเวลาดังกล่าว", span: CONTENT_MM },
      ]),
      makeRow([
        {
          text: "จึงเรียนมาเพื่อทราบ และพิจารณาอนุมัติ",
          span: CONTENT_MM,
          alignment: AlignmentType.CENTER,
        },
      ]),
      blankRow(),
      makeRow([
        { text: "", span: 78 },
        { text: "ลงชื่อ", span: 12 },
        { text: "", span: 47, dotted: true },
        { text: "ผู้ขอแลกเปลี่ยน", span: 25 },
      ]),
      makeRow(
        [
          { text: "", span: 78 },
          {
            text: `(${originalName})`,
            span: 84,
            alignment: AlignmentType.CENTER,
            line: 360,
          },
        ],
        395,
      ),
      makeRow(
        [
          { text: "", span: 78 },
          { text: "ตำแหน่ง", span: 14 },
          { text: originalPosition, span: 61, dotted: true },
          { text: "", span: 9 },
        ],
        565,
      ),
      blankRow(),
      makeRow([
        { text: "", span: 78 },
        { text: "ลงชื่อ", span: 12 },
        { text: replacement ? "" : "-", span: 47, dotted: true },
        { text: "ผู้ปฏิบัติงานแทน", span: 25 },
      ]),
      makeRow(
        [
          { text: "", span: 78 },
          {
            text: replacement
              ? `(${replacementName})`
              : `(${"\u00A0".repeat(14)}-${"\u00A0".repeat(14)})`,
            span: 84,
            alignment: AlignmentType.CENTER,
            line: 360,
          },
        ],
        395,
      ),
      makeRow(
        [
          { text: "", span: 78 },
          { text: "ตำแหน่ง", span: 14 },
          {
            text: replacement ? replacementPosition : "-",
            span: 61,
            dotted: true,
          },
          { text: "", span: 9 },
        ],
        565,
      ),
      blankRow(),
      blankRow(),
      blankRow(),
      makeRow([
        {
          text: approvalText,
          span: CONTENT_MM,
          alignment: AlignmentType.CENTER,
        },
      ]),
      blankRow(),
      makeRow([
        { text: "", span: 46 },
        { text: "ลงชื่อ", span: 9 },
        { text: "", span: 61, dotted: true },
        { text: "", span: 46 },
      ]),
      makeRow(
        [
          { text: "", span: 46 },
          {
            text: `(${approver.name})`,
            span: 70,
            alignment: AlignmentType.CENTER,
            line: 360,
          },
          { text: "", span: 46 },
        ],
        395,
      ),
      new TableRow({
        height: { value: 565, rule: HeightRule.ATLEAST },
        children: [
          makeCell({ text: "", span: 40 }),
          new TableCell({
            width: {
              size: convertMillimetersToTwip(82),
              type: WidthType.DXA,
            },
            columnSpan: 82,
            verticalAlign: VerticalAlign.BOTTOM,
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            borders: noBorders,
            children: approverPosition.map((line) =>
              textParagraph(line, { alignment: AlignmentType.CENTER }),
            ),
          }),
          makeCell({ text: "", span: 40 }),
        ],
      }),
      makeRow([
        { text: "", span: 46 },
        { text: "วันที่", span: 7 },
        { text: approvalDate?.day ?? "", span: 9, dotted: true },
        { text: "เดือน", span: 9 },
        { text: approvalDate?.month ?? "", span: 26, dotted: true },
        { text: "พ.ศ.", span: 7 },
        { text: approvalDate?.year ?? "", span: 12, dotted: true },
        { text: "", span: 46 },
      ]),
    ];

    const table = new Table({
      width: {
        size: convertMillimetersToTwip(CONTENT_MM),
        type: WidthType.DXA,
      },
      columnWidths: Array.from({ length: CONTENT_MM }, () =>
        convertMillimetersToTwip(GRID_MM),
      ),
      layout: TableLayoutType.FIXED,
      borders: tableNoBorders,
      rows,
    });

    children.push(
      new Paragraph({
        pageBreakBefore: index > 0,
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 0, line: 540, lineRule: LineRuleType.EXACT },
        children: [
          new TextRun({
            text: "ใบขอแลกเปลี่ยนเวรปฏิบัติงาน",
            font: FONT,
            size: 36,
            bold: true,
          }),
        ],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: {
          before: convertMillimetersToTwip(2.5),
          after: 0,
          line: 480,
          lineRule: LineRuleType.EXACT,
        },
        children: [
          new TextRun({
            text: set.org.hospitalName,
            font: FONT,
            size: BODY_SIZE,
          }),
        ],
      }),
      table,
    );
  });

  const doc = new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: BODY_SIZE },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(210),
              height: convertMillimetersToTwip(297),
            },
            margin: {
              top: convertMillimetersToTwip(12),
              right: convertMillimetersToTwip(22.8),
              bottom: convertMillimetersToTwip(15),
              left: convertMillimetersToTwip(25),
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return {
    blob,
    filename: "6 ใบขอแลกเปลี่ยนเวร.docx",
  };
}
