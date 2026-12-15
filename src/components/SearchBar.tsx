"use client";

import * as React from "react";
import { Search, Plus, X } from "lucide-react";
import { SUBJECT_YEAR_MAP } from "./categorize";
import type { PeerSupportItem } from "../lib/types";

// ─── FIELD OPTIONS ────────────────────────────────────────────────────────────
export type SearchField = "name" | "block" | "year" | "generation" | "category";

const FIELD_LABELS: Record<SearchField, string> = {
  name: "ชื่อไฟล์",
  block: "Block",
  year: "ชั้นปี",
  generation: "รุ่น",
  category: "ประเภทเอกสาร",
};

// Example shown in the empty input so people see what each field accepts.
const FIELD_EXAMPLES: Record<SearchField, string> = {
  name: "เช่น summary, lecture",
  block: "เช่น GI II, CVS I",
  year: "เช่น 2",
  generation: "เช่น MDCU 80",
  category: "เช่น AC, Summary",
};

const OP_LABELS: Record<LogicOp, string> = { AND: "และ", OR: "หรือ" };

const FIELD_OPTIONS: SearchField[] = [
  "name",
  "block",
  "year",
  "generation",
  "category",
];

// ─── SEARCH BOX (1 กล่อง = field + term) ─────────────────────────────────────
export interface SearchBox {
  id: string;
  field: SearchField;
  term: string;
}

export type LogicOp = "AND" | "OR";

interface SearchBarProps {
  boxes: SearchBox[];
  operators: LogicOp[]; // length = boxes.length - 1, อยู่ระหว่างกล่อง i กับ i+1
  onChange: (boxes: SearchBox[], operators: LogicOp[]) => void;
}

let idCounter = 0;
function newId() {
  idCounter += 1;
  return `box-${Date.now()}-${idCounter}`;
}

export function createEmptyBox(field: SearchField = "name"): SearchBox {
  return { id: newId(), field, term: "" };
}

// ─── URL (share link) ─────────────────────────────────────────────────────────
// Each search box with text is one "q" param: "field:term", e.g. ?q=block:GI II&q=generation:MDCU 80.
// "op" params hold AND/OR between those boxes, in order.

/** Writes the boxes that have text (and the operators between them) into params. */
export function writeSearchParams(params: URLSearchParams, boxes: SearchBox[], operators: LogicOp[]) {
  let kept = 0;
  boxes.forEach((box, i) => {
    const term = box.term.trim();
    if (!term) return;
    // The operator in front of this box (the one after the previous box), skipped for the first kept box.
    if (kept > 0) params.append("op", operators[i - 1] ?? "AND");
    params.append("q", `${box.field}:${term}`);
    kept += 1;
  });
}

/** Reads search boxes from params; returns one empty name box when there are none. */
export function readSearchParams(params: URLSearchParams): { boxes: SearchBox[]; operators: LogicOp[] } {
  const boxes: SearchBox[] = [];
  for (const raw of params.getAll("q")) {
    const colon = raw.indexOf(":");
    const field = raw.slice(0, colon) as SearchField;
    const term = raw.slice(colon + 1);
    if (colon < 0 || !FIELD_OPTIONS.includes(field) || !term.trim()) continue;
    boxes.push({ ...createEmptyBox(field), term });
  }
  if (boxes.length === 0) return { boxes: [createEmptyBox("name")], operators: [] };
  const ops = params.getAll("op");
  const operators = boxes.slice(1).map((_, i): LogicOp => (ops[i] === "OR" ? "OR" : "AND"));
  return { boxes, operators };
}

// ─── matching logic สำหรับ 1 กล่อง ────────────────────────────────────────────
function matchBox(item: PeerSupportItem, box: SearchBox): boolean {
  const term = box.term.trim().toLowerCase();
  if (!term) return true; // กล่องว่าง = ไม่กรอง (ผ่านเสมอ)

  switch (box.field) {
    case "name":
      return item.block_name.toLowerCase().includes(term);
    case "block":
      return item.block.toLowerCase().includes(term);
    case "generation":
      return item.generation.toLowerCase().includes(term);
    case "category":
      return item.category.toLowerCase().includes(term);
    case "year": {
      const year = SUBJECT_YEAR_MAP[item.block];
      const yearStr = year === undefined ? "other" : String(year);
      // รองรับพิมพ์ "1" หรือ "other" หรือ "ปี1" ฯลฯ
      const normalizedTerm = term.replace("ปี", "").trim();
      return yearStr === normalizedTerm || yearStr.includes(normalizedTerm);
    }
    default:
      return true;
  }
}

// ─── ประเมินผลลัพธ์ทั้งหมด: ซ้าย → ขวา ตาม operator ───────────────────────────
// box1 AND box2 OR box3  =  (box1 AND box2) OR box3
export function evaluateSearch(
  item: PeerSupportItem,
  boxes: SearchBox[],
  operators: LogicOp[],
): boolean {
  const activeBoxes = boxes.filter((b) => b.term.trim() !== "");
  if (activeBoxes.length === 0) return true; // ไม่มีกล่องไหน active เลย = ผ่านหมด

  let result = matchBox(item, boxes[0]);
  for (let i = 1; i < boxes.length; i++) {
    const op = operators[i - 1] ?? "AND";
    const current = matchBox(item, boxes[i]);
    result = op === "AND" ? result && current : result || current;
  }
  return result;
}

// ─── SINGLE SEARCH BOX UI ─────────────────────────────────────────────────────
function SearchBoxInput({
  box,
  onUpdate,
  onRemove,
  canRemove,
}: {
  box: SearchBox;
  onUpdate: (box: SearchBox) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "stretch",
        border: "1.5px solid #E2E8F0",
        borderRadius: 9,
        overflow: "hidden",
        background: "white",
        flex: "1 1 220px",
        minWidth: 200,
      }}
    >
      <select
        value={box.field}
        onChange={(e) =>
          onUpdate({ ...box, field: e.target.value as SearchField })
        }
        style={{
          border: "none",
          borderRight: "1.5px solid #E2E8F0",
          background: "#F8FAFC",
          color: "#475569",
          fontSize: 12,
          fontWeight: 600,
          padding: "0 8px",
          outline: "none",
          cursor: "pointer",
        }}
      >
        {FIELD_OPTIONS.map((f) => (
          <option key={f} value={f}>
            {FIELD_LABELS[f]}
          </option>
        ))}
      </select>

      <div
        style={{
          position: "relative",
          flex: 1,
          display: "flex",
          alignItems: "center",
        }}
      >
        <Search
          size={13}
          color="#94A3B8"
          style={{ position: "absolute", left: 8 }}
        />
        <input
          data-search-box={box.id}
          value={box.term}
          onChange={(e) => onUpdate({ ...box, term: e.target.value })}
          placeholder={`ค้นหา${FIELD_LABELS[box.field]} ${FIELD_EXAMPLES[box.field]}`}
          style={{
            border: "none",
            outline: "none",
            fontSize: 13,
            padding: "8px 8px 8px 28px",
            width: "100%",
            color: "#0F172A",
          }}
        />
      </div>

      {canRemove && (
        <button
          type="button"
          onClick={onRemove}
          style={{
            border: "none",
            background: "transparent",
            color: "#CBD5E1",
            cursor: "pointer",
            padding: "0 8px",
            display: "flex",
            alignItems: "center",
          }}
          aria-label="ลบกล่องค้นหา"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

// ─── OPERATOR TOGGLE (AND/OR ระหว่างกล่อง) ───────────────────────────────────
function OperatorToggle({
  value,
  onChange,
}: {
  value: LogicOp;
  onChange: (v: LogicOp) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(value === "AND" ? "OR" : "AND")}
      style={{
        flexShrink: 0,
        padding: "6px 12px",
        borderRadius: 999,
        border: "none",
        background: value === "AND" ? "#E0F2FE" : "#FCE7F3",
        color: value === "AND" ? "#0369A1" : "#BE185D",
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: "0.04em",
        cursor: "pointer",
      }}
      title={
        value === "AND"
          ? "และ (AND): ต้องตรงทุกเงื่อนไข · คลิกเพื่อเปลี่ยนเป็น หรือ"
          : "หรือ (OR): ตรงเงื่อนไขใดก็ได้ · คลิกเพื่อเปลี่ยนเป็น และ"
      }
    >
      {OP_LABELS[value]} ⇄
    </button>
  );
}

// ─── SEARCH BAR (main export) ────────────────────────────────────────────────
export function SearchBar({ boxes, operators, onChange }: SearchBarProps) {
  const updateBox = (index: number, updated: SearchBox) => {
    const next = [...boxes];
    next[index] = updated;
    onChange(next, operators);
  };

  const removeBox = (index: number) => {
    const nextBoxes = boxes.filter((_, i) => i !== index);
    const opIndex = index === 0 ? 0 : index - 1;
    const nextOps = operators.filter((_, i) => i !== opIndex);
    onChange(nextBoxes, nextOps);
  };

  const addBox = () => {
    const nextBoxes = [...boxes, createEmptyBox()];
    const nextOps = [...operators, "AND" as LogicOp];
    onChange(nextBoxes, nextOps);
  };

  const updateOperator = (index: number, value: LogicOp) => {
    const next = [...operators];
    next[index] = value;
    onChange(boxes, next);
  };

  const clearAll = () => {
    onChange([createEmptyBox()], []);
  };

  // Clicking a field chip: reuse an empty box (switching its field), or add a new box for that field.
  const pickField = (field: SearchField) => {
    const emptyIndex = boxes.findIndex((b) => b.term.trim() === "");
    let target: SearchBox;
    if (emptyIndex >= 0) {
      target = { ...boxes[emptyIndex], field };
      const next = [...boxes];
      next[emptyIndex] = target;
      onChange(next, operators);
    } else {
      target = createEmptyBox(field);
      onChange([...boxes, target], [...operators, "AND"]);
    }
    setTimeout(() => {
      document.querySelector<HTMLInputElement>(`[data-search-box="${target.id}"]`)?.focus();
    }, 0);
  };
  const usedFields = new Set(boxes.map((b) => b.field));

  const hasActiveSearch = boxes.some((b) => b.term.trim() !== "");

  return (
    <div
      style={{
        background: "white",
        borderRadius: 12,
        border: "1px solid #E2E8F0",
        padding: 16,
        marginBottom: 16,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 12,
        }}
      >
        <span
          style={{
            fontSize: 14,
            fontWeight: 700,
            // color: "#64748B",
            // letterSpacing: "0.07em",
          }}
        >
          Advanced Search
        </span>
        {hasActiveSearch && (
          <span
            onClick={clearAll}
            style={{
              fontSize: 11,
              color: "#EF4444",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            Clear
          </span>
        )}
      </div>

      {/* What can be searched: clickable, so the other fields are easy to discover */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          marginTop: -4,
          marginBottom: 10,
        }}
      >
        <span style={{ fontSize: 12, color: "#64748B" }}>ค้นหาได้จาก:</span>
        {FIELD_OPTIONS.map((f) => {
          const used = usedFields.has(f);
          return (
            <button
              key={f}
              type="button"
              onClick={() => pickField(f)}
              title={`ค้นหาจาก${FIELD_LABELS[f]} ${FIELD_EXAMPLES[f]}`}
              style={{
                padding: "3px 10px",
                borderRadius: 999,
                border: used ? "1px solid #E5007D" : "1px solid #E2E8F0",
                background: used ? "#FCE7F3" : "#F8FAFC",
                color: used ? "#BE185D" : "#475569",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {FIELD_LABELS[f]}
            </button>
          );
        })}
        <span style={{ fontSize: 11, color: "#94A3B8" }}>
          · ใช้หลายเงื่อนไขพร้อมกันได้ด้วย “+ เพิ่มเงื่อนไข”
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
        }}
      >
        {boxes.map((box, i) => (
          <React.Fragment key={box.id}>
            <SearchBoxInput
              box={box}
              onUpdate={(updated) => updateBox(i, updated)}
              onRemove={() => removeBox(i)}
              canRemove={boxes.length > 1}
            />
            {i < boxes.length - 1 && (
              <OperatorToggle
                value={operators[i] ?? "AND"}
                onChange={(v) => updateOperator(i, v)}
              />
            )}
          </React.Fragment>
        ))}

        <button
          type="button"
          onClick={addBox}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "8px 12px",
            borderRadius: 9,
            border: "1.5px dashed #CBD5E1",
            background: "transparent",
            color: "#64748B",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            flexShrink: 0,
          }}
          title="เพิ่มอีกกล่องเพื่อค้นหาหลายอย่างพร้อมกัน เช่น Block: GI II และ รุ่น: MDCU 80"
        >
          <Plus size={14} />
          เพิ่มเงื่อนไข
        </button>
      </div>
    </div>
  );
}
