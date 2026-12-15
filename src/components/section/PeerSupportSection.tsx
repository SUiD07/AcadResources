import { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { FilterBar, filterBlocksByYear } from "../FilterBar";
import { ContentCategory } from "../ContentCategory";
import { FolderSettingsProvider } from "../folder/FolderDisplayContext";
import { FolderReclassifyContext } from "../folder/FolderReclassifyContext";
import {
  createStudentDocument,
  getStudentDocuments,
  updateStudentDocument,
  deleteStudentDocument,
  getKeywordConfigs,
  syncFolders,
} from "../../lib/dataService";
import type { StudentDocument, PeerSupportItem, KeywordConfig } from "../../lib/types";
import * as googleDrive from "../../lib/googleDriveService";
import { initializeCategorizer } from "../categorize";
import { classifyDocument } from "../../lib/KeywordMatching";
import { Button } from "../ui/button";
import { Plus, Search, RefreshCcw, ChevronDown, ChevronUp, LayoutGrid, List } from "lucide-react";
import { useIsMobile } from "../ui/use-mobile";
import { extractDriveId } from "../../lib/supabase";
import {
  AddResourceDialog,
  type ResourceFormData,
} from "../admin/AddResourceDialog";
import { EditResourceDialog } from "../admin/EditResourceDialog";
import { DeleteConfirmDialog } from "../admin/DeleteConfirmDialog";
import { SearchBar, evaluateSearch, readSearchParams, writeSearchParams } from "../SearchBar";
import type { SearchBox, LogicOp } from "../SearchBar";
import { Virtuoso } from "react-virtuoso";
import { syncStudentDocumentsFromDrive } from '../../lib/syncStudentDocumentsFromDrive'
import { buildClassificationSummary } from "../../lib/KeywordMatching";

// ─── TYPE ORDER ─────────────────────────────────────────────────────────────
const DOC_TYPE_ORDER = [
  "Precourse",
  "AC",
  "Summary",
  "Peer Tutoring",
  "Mock Exam",
  "Lab & Spottest",
  "NLE 1",
  "NLE 2",
  "Resources",
  "Survival Guide",
  "Lecture Slide",
  "Textbook",
  "Checklist",
  "Guideline"
];

const TYPE_COLORS: Record<string, string> = {
  Precourse: "#0EA5E9",
  AC: "#3B82F6",
  Summary: "#10B981",
  "Peer Tutoring": "#8B5CF6",
  "Mock Exam": "#F43F5E",
  "Lab & Spottest": "#F59E0B",
  "NLE 1": "#EC4899",
  "NLE 2": "#D946EF",
  Resources: "#06B6D4",
  "Survival Guide": "#84CC16",
  "Lecture Slide": "#06B6D4",
  "Textbook": "#EC4899",
  "Checklist": "#D946EF",
  "Guideline": "#F59E0B"
};



function isUnclassifiedCategory(
  category: string | undefined,
  knownTypes: string[],
) {
  return (
    !category ||
    category === "Unknown" ||
    !knownTypes.includes(category)
  );
}

interface PeerSupportSectionProps {
  isAdmin?: boolean;
  isMobile?: boolean;
  defaultYear?: string;
}

interface SubjectCardProps {
  subject: string;
  items: PeerSupportItem[];
  isAdmin: boolean;
  knownTypes: string[];
  viewMode: "grid" | "list";
  onEdit?: (item: PeerSupportItem) => void;
  onDelete?: (item: PeerSupportItem) => void;
}

function formatGenerationRanges(gens: string[]): string[] {
  const nums = gens
    .map((g) => g.match(/\d+/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => Number.parseInt(m[0], 10))
    .sort((a, b) => a - b);

  if (nums.length === 0) return [];

  const ranges: { start: number; end: number }[] = [];
  let start = nums[0];
  let end = nums[0];

  for (let i = 1; i < nums.length; i++) {
    if (nums[i] === end + 1) {
      end = nums[i];
    } else {
      ranges.push({ start, end });
      start = nums[i];
      end = nums[i];
    }
  }
  ranges.push({ start, end });

  return ranges
    .sort((a, b) => b.start - a.start) // รุ่นใหม่สุดอยู่หน้าสุด
    .map((r) => (r.start === r.end ? `MDCU ${r.start}` : `MDCU ${r.start}-${r.end}`));
}

function SubjectCard({
  subject,
  items,
  isAdmin,
  knownTypes,
  viewMode,
  onEdit,
  onDelete,
}: SubjectCardProps) {
  const [expanded, setExpanded] = useState(false);

  const typesPresent = [
    ...knownTypes.filter((t) =>
      items.some((i) => i.category === t)
    ),
    ...(items.some((i) =>
      isUnclassifiedCategory(i.category, knownTypes)
    )
      ? ["ไม่ระบุประเภท"]
      : []),
  ];

  const rawGens = [...new Set(items.map((i) => i.generation))].filter(
    (g) => g !== "Auto-Detected",
  );
  const gens = formatGenerationRanges(rawGens);

  const hasUnknownGen = items.some(
    (i) => !i.generation || i.generation === "Auto-Detected",
  );

  const boardExamsPresent = [
    ...new Set(
      items
        .map((i) => i.board_exam)
        .filter((b): b is string => Boolean(b) && b !== "None"),
    ),
  ];

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden mb-3 w-full">
      <div
        role="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="flex items-start sm:items-center justify-between gap-2 cursor-pointer select-none px-4 sm:px-6 py-4 hover:bg-slate-50 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-slate-900 text-base wrap-break-word">{subject}</h3>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {typesPresent.map((t) => (
              <span
                key={t}
                className="text-xs px-2 py-0.5 rounded-full font-semibold whitespace-nowrap"
                style={{
                  background: `${TYPE_COLORS[t] ?? "#6B7280"}18`,
                  color: TYPE_COLORS[t] ?? "#6B7280",
                }}
              >
                {t} (
                {
                  items.filter((i) =>
                    t === "ไม่ระบุประเภท"
                      ? isUnclassifiedCategory(i.category, knownTypes)
                      : i.category === t
                  ).length
                }
                )
              </span>
            ))}
            {boardExamsPresent.map((b) => (
              <span
                key={b}
                className="text-xs px-2 py-0.5 rounded-full font-semibold whitespace-nowrap"
                style={{ background: "#FFFBEB", color: "#B45309" }}
              >
                {b} (
                {items.filter((i) => i.board_exam === b).length}
                )
              </span>
            ))}
            {gens.map((g) => (
              <span
                key={g}
                className="text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap"
                style={{ background: "#EEF2FF", color: "#4F46E5" }}
              >
                {g}
              </span>
            ))}
            {hasUnknownGen && (
              <span className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: "#F1F5F9", color: "#94A3B8" }}>
                ไม่ระบุรุ่น
              </span>
            )}
          </div>
        </div>
        <span className="text-slate-400 ml-2 sm:ml-4 shrink-0 mt-1 sm:mt-0">
          {expanded ? <ChevronUp className="w-5 h-5" /> : <ChevronDown className="w-5 h-5" />}
        </span>
      </div>

      {expanded && (
        <div className="border-t border-slate-100 px-4 sm:px-6 py-4 space-y-3 bg-slate-50/50">
          {typesPresent.map((type) => (
            <ContentCategory
              key={type}
              categoryName={type}
              items={
                type === "ไม่ระบุประเภท"
                  ? items.filter((i) =>
                    isUnclassifiedCategory(i.category, knownTypes)
                  )
                  : items.filter((i) => i.category === type)
              }
              isAdmin={isAdmin}
              defaultExpanded={type === "Precourse"}
              viewMode={viewMode}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function PeerSupportSection({
  isAdmin = false,
  isMobile = false,
  defaultYear,
}: PeerSupportSectionProps) {
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<(ResourceFormData & { id: string }) | null>(null);
  const [deletingItem, setDeletingItem] = useState<{ id: string; name: string } | null>(null);

  // ─── Global view mode ────────────────────────────────────────────────────
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const handleAdd = async (data: ResourceFormData) => {
    const driveId = extractDriveId(data.driveLink);
    const existingDocs = await getStudentDocuments();
    const existingDoc = driveId
      ? existingDocs.find((doc) => doc.drive_id === driveId)
      : null;

    const shouldOverride = Boolean(data.isOverridden ?? existingDoc);
    const generation = fromGenerationLabel(data.generation);
    const fallbackTitle = data.fileName || data.driveLink || "Untitled resource";

    const folderPath = existingDoc?.folder_path || data.folderPath || "";

    const classifiedDoc: StudentDocument = {
      id: existingDoc?.id ?? -1,
      title: fallbackTitle,
      file_url: data.driveLink,
      folder_path: folderPath,
      uploaded_by: "admin",
      upload_date: new Date().toISOString(),
      block: data.block,
      doc_type: data.category,
      generation,
      thumbnail_url: data.thumbnail || undefined,
      drive_id: driveId ?? undefined,
      board_exam: data.boardExam || undefined,
      is_overridden: shouldOverride,
    };

    if (existingDoc && driveId) {
      const updates: Partial<StudentDocument> = {
        title: fallbackTitle,
        file_url: data.driveLink,
        folder_path: folderPath,
        thumbnail_url: data.thumbnail || undefined,
        generation,
        block: shouldOverride ? data.block : existingDoc.block,
        doc_type: shouldOverride ? data.category : existingDoc.doc_type,
        board_exam: shouldOverride ? (data.boardExam || undefined) : existingDoc.board_exam,
        drive_id: driveId,
        is_overridden: shouldOverride,
      };

      if (!shouldOverride) {
        const blockConfig = classifyDocument(classifiedDoc, configs, "block_mapping");
        const typeConfig = classifyDocument(classifiedDoc, configs, "doc_type");
        const boardConfig = classifyDocument(classifiedDoc, configs, "board_exam");

        updates.block = blockConfig ? blockConfig.label : existingDoc.block || "Unclassified";
        updates.doc_type = typeConfig ? typeConfig.label : existingDoc.doc_type || "Unknown";
        updates.board_exam = boardConfig ? boardConfig.label : undefined;
      }

      await updateStudentDocument(existingDoc.id, updates);
    } else {
      const blockConfig = classifyDocument(classifiedDoc, configs, "block_mapping");
      const typeConfig = classifyDocument(classifiedDoc, configs, "doc_type");
      const boardConfig = classifyDocument(classifiedDoc, configs, "board_exam");

      const recordToCreate: Partial<StudentDocument> = {
        title: fallbackTitle,
        file_url: data.driveLink,
        folder_path: folderPath,
        uploaded_by: "admin",
        upload_date: new Date().toISOString(),
        block: shouldOverride ? data.block : blockConfig ? blockConfig.label : "Unclassified",
        doc_type: shouldOverride ? data.category : typeConfig ? typeConfig.label : "Unknown",
        generation,
        thumbnail_url: data.thumbnail || undefined,
        drive_id: driveId ?? undefined,
        board_exam: shouldOverride ? (data.boardExam || undefined) : boardConfig ? boardConfig.label : undefined,
        is_overridden: shouldOverride,
      };

      await createStudentDocument(recordToCreate);
    }

    const blocksInYear = selectedYear.length > 0 ? getBlocksInYear(selectedYear, yearMap) : [];
    const updated = await getStudentDocuments(blocksInYear.length > 0 ? { blocks: blocksInYear } : undefined);
    setStudentDocs(updated);
  };

  const handleEdit = async (data: ResourceFormData & { id: string }) => {
    const docId = parseInt(data.id.replace("doc-", ""), 10);

    const updates: any = {
      title: data.fileName,
      block: data.block,
      folder_path: data.folderPath,
      doc_type: data.category,
      board_exam: data.boardExam || null,
      generation: fromGenerationLabel(data.generation),
      is_overridden: data.isOverridden,
    };

    await updateStudentDocument(docId, updates);
    const blocksInYear = selectedYear.length > 0 ? getBlocksInYear(selectedYear, yearMap) : [];
    const updated = await getStudentDocuments(blocksInYear.length > 0 ? { blocks: blocksInYear } : undefined);
    setStudentDocs(updated);
  };

  const handleDelete = async () => {
    if (!deletingItem) return;
    const docId = parseInt(deletingItem.id.replace("doc-", ""), 10);
    await deleteStudentDocument(docId);
    const blocksInYear = selectedYear.length > 0 ? getBlocksInYear(selectedYear, yearMap) : [];
    const updated = await getStudentDocuments(blocksInYear.length > 0 ? { blocks: blocksInYear } : undefined);
    setStudentDocs(updated);
  };

  const isMobileScreen = useIsMobile();
  // Filters are kept in the URL (?year=2&block=...) so a filtered view can be shared as a link.
  const [searchParams, setSearchParams] = useSearchParams();
  const readParam = (key: string): string[] => searchParams.getAll(key).filter(Boolean);
  const [selectedYear, setSelectedYear] = useState<string[]>(() =>
    searchParams.has("year") ? readParam("year") : defaultYear ? [defaultYear] : [],
  );
  const [selectedGeneration, setSelectedGeneration] = useState<string[]>(() => readParam("gen"));
  const [selectedBlock, setSelectedBlock] = useState<string[]>(() => readParam("block"));
  const [selectedCategory, setSelectedCategory] = useState<string[]>(() => readParam("type"));
  const [selectedBoardExam, setSelectedBoardExam] = useState<string[]>(() => readParam("board"));
  // Advanced Search boxes are in the link too (?q=field:term&op=AND).
  const [initialSearch] = useState(() => readSearchParams(searchParams));
  const [searchBoxes, setSearchBoxes] = useState<SearchBox[]>(initialSearch.boxes);
  const [searchOperators, setSearchOperators] = useState<LogicOp[]>(initialSearch.operators);
  const [linkCopied, setLinkCopied] = useState(false);

  // Desktop: the filter + documents row takes exactly the screen height left below it, so the
  // page itself does not scroll; only the document list (and the filter options) scroll inside.
  const contentRowRef = useRef<HTMLDivElement>(null);
  const [contentRowH, setContentRowH] = useState<number | null>(null);
  useEffect(() => {
    if (isMobileScreen) {
      setContentRowH(null);
      return;
    }
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const row = contentRowRef.current;
        if (!row) return;
        const rect = row.getBoundingClientRect();
        const rowTop = rect.top + window.scrollY;
        // Space the page needs below the row: the content wrapper's bottom padding + the footer.
        // Measured from the wrapper (not <main>, which stretches) so the result does not feed back on itself.
        const wrapper = row.closest("main")?.firstElementChild as HTMLElement | null;
        const footer = document.querySelector("footer");
        const below =
          (wrapper ? wrapper.getBoundingClientRect().bottom - rect.bottom : 0) + (footer?.offsetHeight ?? 0);
        setContentRowH(Math.max(Math.floor(window.innerHeight - rowTop - below), 420));
      });
    };
    measure();
    window.addEventListener("resize", measure);
    // The header above can change height (sync messages, search boxes added): re-measure then.
    const observer = new ResizeObserver(measure);
    const header = contentRowRef.current?.parentElement;
    if (header) observer.observe(header);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [isMobileScreen]);

  // Write the current filters back to the URL (replace, so filter clicks don't fill the history).
  useEffect(() => {
    const next = new URLSearchParams();
    // "year" is always written, even when empty, so "all years" survives a shared link.
    if (selectedYear.length === 0) next.set("year", "");
    selectedYear.forEach((v) => next.append("year", v));
    selectedGeneration.forEach((v) => next.append("gen", v));
    selectedBlock.forEach((v) => next.append("block", v));
    selectedCategory.forEach((v) => next.append("type", v));
    selectedBoardExam.forEach((v) => next.append("board", v));
    writeSearchParams(next, searchBoxes, searchOperators);
    if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
  }, [selectedYear, selectedGeneration, selectedBlock, selectedCategory, selectedBoardExam, searchBoxes, searchOperators]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      window.prompt("Copy this link:", window.location.href);
    }
  };


  const [studentDocs, setStudentDocs] = useState<StudentDocument[]>([]);
  const [configs, setConfigs] = useState<KeywordConfig[]>([]);
  const [peerItems, setPeerItems] = useState<PeerSupportItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  // Folder currently being bulk-reclassified (null = none). Blocks Drive sync.
  const [reclassifyPath, setReclassifyPath] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  // Bumped after a Drive sync so the folders are reloaded.
  const [folderReloadKey, setFolderReloadKey] = useState(0);
  const [loadingYears, setLoadingYears] = useState<string[]>([]);
  const [loadedYears, setLoadedYears] = useState<string[]>([]);
  const fetchedYears = useRef<Set<string>>(new Set());

  // Load configs once on mount
  useEffect(() => {
    async function loadConfigs() {
      try {
        const cfgs = await getKeywordConfigs();
        initializeCategorizer(cfgs);
        setConfigs(cfgs);
      } catch (error) {
        console.error("Error loading configs:", error);
      }
    }
    loadConfigs();
  }, []);

  // yearMap must come before any effect that depends on it
  const yearMap = useMemo(() => {
    const map: Record<string, number | 'other'> = {};
    configs
      .filter(c => c.config_type === 'block_mapping')
      .forEach(c => {
        map[c.label] = c.year === 'other' || !c.year ? 'other' : Number(c.year);
      });
    return map;
  }, [configs]);

  function getBlocksInYear(selectedYear: string[], yearMap: Record<string, number | 'other'>): string[] {
    const blocks = Object.entries(yearMap)
      .filter(([_block, year]) => {
        const yearStr = year === 'other' ? 'other' : String(year);
        return selectedYear.includes(yearStr);
      })
      .map(([block]) => block);

    if (selectedYear.includes('other')) {
      blocks.push('Unclassified');
    }
    return blocks;
  }

  useEffect(() => {
    if (Object.keys(yearMap).length === 0) return;

    const yearsToCheck =
      selectedYear.length > 0
        ? selectedYear
        : Array.from(new Set(Object.values(yearMap).map(String)));

    const missingYears = yearsToCheck.filter((y) => !fetchedYears.current.has(y));

    if (missingYears.length === 0) {
      setIsLoading(false);
      return;
    }

    async function loadMissingYears() {
      const isVeryFirstLoad = fetchedYears.current.size === 0;
      if (isVeryFirstLoad) setIsLoading(true);
      setLoadingYears(missingYears);

      try {
        const blocks = getBlocksInYear(missingYears, yearMap);
        const newDocs = await getStudentDocuments(blocks.length > 0 ? { blocks } : undefined);

        setStudentDocs((prev) => {
          const existingIds = new Set(prev.map((d) => d.id));
          return [...prev, ...newDocs.filter((d) => !existingIds.has(d.id))];
        });

        missingYears.forEach((y) => fetchedYears.current.add(y));
        setLoadedYears((prev) => Array.from(new Set([...prev, ...missingYears])));   // ⬅️ เพิ่มบรรทัดนี้
      } catch (error) {
        console.error("Error loading documents:", error);
      } finally {
        setIsLoading(false);
        setLoadingYears([]);
      }
    }

    loadMissingYears();
  }, [selectedYear, yearMap]);

  // Reload documents after a bulk reclassify changed files.
  const refreshDocs = async () => {
    const blocksInYear = selectedYear.length > 0 ? getBlocksInYear(selectedYear, yearMap) : [];
    const docs = await getStudentDocuments(blocksInYear.length > 0 ? { blocks: blocksInYear } : undefined);
    setStudentDocs(docs);
  };

  const reclassifyOptions = useMemo(() => {
    const labels = (type: string) =>
      Array.from(new Set(configs.filter((c) => c.config_type === type).map((c) => c.label)));
    return {
      docTypes: labels("doc_type"),
      boardExams: labels("board_exam"),
      blocks: labels("block_mapping"),
    };
  }, [configs]);

  const handleDriveSync = async () => {
    if (isSyncingDrive || reclassifyPath !== null) return;

    setIsSyncingDrive(true);
    setSyncMessage(null);
    setSyncFailed(false);

    try {
      await syncStudentDocumentsFromDrive();
      // Refresh the folders table and link new files to their folder before reloading the files.
      let foldersRefreshed = true;
      try {
        await syncFolders();
      } catch (folderError) {
        foldersRefreshed = false;
        console.error("Folder refresh failed:", folderError);
      }
      const blocksInYear = selectedYear.length > 0 ? getBlocksInYear(selectedYear, yearMap) : [];
      const docs = await getStudentDocuments(blocksInYear.length > 0 ? { blocks: blocksInYear } : undefined);
      setStudentDocs(docs);
      setFolderReloadKey((k) => k + 1);
      setSyncMessage(
        foldersRefreshed
          ? 'Drive sync completed.'
          : 'Drive sync completed, but the folder list could not be refreshed. Run the sync again.',
      );
      if (!foldersRefreshed) setSyncFailed(true);
    } catch (syncError) {
      console.error("Drive sync failed:", syncError);
      setSyncFailed(true);
      setSyncMessage(syncError instanceof Error ? `Drive sync failed: ${syncError.message}` : 'Drive sync failed.');
    } finally {
      setIsSyncingDrive(false);
    }
  };

  const allItems = useMemo<PeerSupportItem[]>(
    () => {
      return studentDocs.map((doc) => {
        const blockConfig = classifyDocument(doc, configs, 'block_mapping');
        const typeConfig = classifyDocument(doc, configs, 'doc_type');
        const boardConfig = classifyDocument(doc, configs, 'board_exam');

        const finalBlock = doc.is_overridden && doc.block
          ? doc.block
          : (blockConfig ? blockConfig.label : 'Unclassified');
        const finalCategory = doc.is_overridden && doc.doc_type
          ? doc.doc_type
          : (typeConfig ? typeConfig.label : 'Unknown');
        const finalBoardExam = doc.is_overridden && doc.board_exam
          ? doc.board_exam
          : (boardConfig ? boardConfig.label : 'None');

        const classificationSummary = isAdmin ? buildClassificationSummary(doc, configs) : undefined;

        return {
          id: `doc-${doc.id}`,
          block_name: doc.title,
          thumbnail: doc.thumbnail_url || "",
          drive_link: doc.file_url,
          generation: toGenerationLabel(doc.generation),
          block: finalBlock,
          category: finalCategory,
          board_exam: finalBoardExam,
          folder_path: doc.folder_path,
          folder_drive_id: doc.folder_drive_id,
          classificationSummary,
        };
      });
    },
    [studentDocs, configs, isAdmin],
  );

  const knownDocTypes = useMemo(() => {
    const fromConfigs = configs
      .filter((c) => c.config_type === "doc_type")
      .map((c) => c.label);

    return [...new Set([...DOC_TYPE_ORDER, ...fromConfigs])];
  }, [configs]);

  const knownGenerations = useMemo(() => {
    return configs
      .filter((c) => c.config_type === 'generation')
      .map((c) => c.label);
  }, [configs]);

  const blockOrderMap = useMemo(() => {
    const orderedBlocks = configs
      .filter((c) => c.config_type === 'block_mapping')
      .sort((a, b) => {
        const aOrder = typeof a.sort_order === 'number' ? a.sort_order : Number.MAX_SAFE_INTEGER;
        const bOrder = typeof b.sort_order === 'number' ? b.sort_order : Number.MAX_SAFE_INTEGER;
        return aOrder - bOrder;
      });

    return orderedBlocks.reduce<Record<string, number>>((map, config, index) => {
      map[config.label] = index;
      return map;
    }, {});
  }, [configs]);

  const filterOptions = useMemo(() => {
    const genSet = new Set([
      ...knownGenerations,
      ...allItems.map((d) => d.generation).filter((g) => g !== 'Auto-Detected'),
    ]);
    const blockSet = new Set(allItems.map((d) => d.block));
    const typeSet = new Set(allItems.map((d) => d.category));
    const boardExamSet = new Set(
      allItems.map((d) => d.board_exam).filter((b): b is string => Boolean(b) && b !== 'None')
    );
    const blockOrder = (block: string) => {
      const index = blockOrderMap[block];
      return typeof index === 'number' ? index : Number.MAX_SAFE_INTEGER;
    };

    return {
      generations: [...genSet].sort((a, b) => b.localeCompare(a)),
      blocks: [...blockSet].sort((a, b) => blockOrder(a) - blockOrder(b) || a.localeCompare(b)),
      types: knownDocTypes.filter((t) => typeSet.has(t)),
      boardExams: [...boardExamSet].sort(),
    };
  }, [allItems, knownDocTypes, knownGenerations, blockOrderMap]);

  // Skip the first run: blocks from a shared link must survive while documents are still loading.
  const skipBlockCleanup = useRef(true);
  useEffect(() => {
    if (skipBlockCleanup.current) {
      skipBlockCleanup.current = false;
      return;
    }
    if (selectedYear.length === 0) return;
    const validBlocks = filterBlocksByYear(filterOptions.blocks, selectedYear);
    const stillValid = selectedBlock.filter((b) => validBlocks.includes(b));
    if (stillValid.length !== selectedBlock.length) setSelectedBlock(stillValid);
  }, [selectedYear]);

  const filteredItems = useMemo(
    () =>
      allItems.filter((item) => {
        if (selectedYear.length > 0) {
          const blockYear = yearMap[item.block];
          const blockYearStr = blockYear === undefined ? "other" : String(blockYear);
          if (!selectedYear.includes(blockYearStr)) return false;
        }

        const genVal = !item.generation || item.generation === 'Auto-Detected' ? 'other' : item.generation;
        const genMatch =
          selectedGeneration.length === 0 ||
          (genVal === 'other'
            ? selectedGeneration.includes('other')
            : selectedGeneration.includes(genVal));

        const blockVal = !item.block || item.block === "Unclassified" ? "other" : item.block;
        const blockMatch = selectedBlock.length === 0 || (blockVal === "other" ? selectedBlock.includes("other") || selectedBlock.length === 0 : selectedBlock.includes(blockVal));

        const catVal = isUnclassifiedCategory(
          item.category,
          knownDocTypes,
        )
          ? "other"
          : item.category;
        const catMatch = selectedCategory.length === 0 || (catVal === "other" ? selectedCategory.includes("other") || selectedCategory.length === 0 : selectedCategory.includes(catVal));

        const boardVal = !item.board_exam || item.board_exam === "None" ? "other" : item.board_exam;
        const boardMatch = selectedBoardExam.length === 0
          ? boardVal === "other"
          : selectedBoardExam.includes(boardVal);

        if (!genMatch || !blockMatch || !catMatch || !boardMatch) return false;
        return evaluateSearch(item, searchBoxes, searchOperators);
      }),
    [allItems, selectedYear, selectedGeneration, selectedBlock, selectedCategory, selectedBoardExam, searchBoxes, searchOperators, yearMap],
  );

  function toGenerationLabel(n: number | undefined | null): string {
    return n && n !== 0 ? `MDCU ${n}` : 'Auto-Detected';
  }
  function fromGenerationLabel(label: string): number {
    const match = label.match(/\d+/);
    return match ? Number.parseInt(match[0], 10) : 0;
  }

  const groupedBySubject = useMemo(() => {
    const map: Record<string, PeerSupportItem[]> = {};
    filteredItems.forEach((item) => {
      const key = item.block && item.block !== "Unclassified" ? item.block : "ไม่ระบุวิชา";
      if (!map[key]) map[key] = [];
      map[key].push(item);
    });

    return Object.entries(map)
      .sort(([a], [b]) => {
        if (a === "ไม่ระบุวิชา") return 1;
        if (b === "ไม่ระบุวิชา") return -1;

        const aOrder = blockOrderMap[a] ?? Number.MAX_SAFE_INTEGER;
        const bOrder = blockOrderMap[b] ?? Number.MAX_SAFE_INTEGER;
        if (aOrder !== bOrder) return aOrder - bOrder;

        return a.localeCompare(b);
      })
      .map(([subject, items]) => ({ subject, items }));
  }, [filteredItems, blockOrderMap]);

  return (
    <FolderSettingsProvider isAdmin={isAdmin} reloadKey={folderReloadKey}>
      <FolderReclassifyContext.Provider
        value={{
          options: reclassifyOptions,
          syncing: isSyncingDrive,
          busyPath: reclassifyPath,
          setBusyPath: setReclassifyPath,
          onChanged: refreshDocs,
          notify: (message, failed = false) => {
            setSyncMessage(message);
            setSyncFailed(failed);
          },
        }}
      >
        <div className="pb-20 lg:pb-0 w-full max-w-full overflow-x-hidden">
          <div className="mb-6 sm:mb-8">
            <p className="text-xs text-slate-400 font-normal">
              พบการ filter ผิดแจ้ง LINE: <span className="font-medium text-slate-500">0905588858</span> (ภูมิ MDCU80)
            </p>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-2">
              <h1 className="text-slate-900 font-bold text-[24px]">
                Peer Support Resources
              </h1>
              {isAdmin && (
                <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleDriveSync}
                    disabled={isSyncingDrive || reclassifyPath !== null}
                    className="w-full sm:w-auto"
                  >
                    <RefreshCcw className={`w-4 h-4 mr-2${isSyncingDrive ? ' animate-spin' : ''}`} />
                    {isSyncingDrive ? 'Syncing Drive...' : 'Sync Drive'}
                  </Button>
                  <Button size="sm" onClick={() => setAddDialogOpen(true)} className="bg-[#E5007D] hover:bg-[#c00069] text-white w-full sm:w-auto">
                    <Plus className="w-4 h-4 mr-2" /> Add New Resource
                  </Button>
                </div>
              )}
            </div>
            {isAdmin && syncMessage && (
              <p role={syncFailed ? "alert" : "status"} className={`text-sm ${syncFailed ? 'text-red-600' : 'text-emerald-700'}`}>
                {syncMessage}
              </p>
            )}
            <p className="text-slate-600 text-sm sm:text-base">Browse and access peer-created academic materials</p>
          </div>

          <SearchBar
            boxes={searchBoxes}
            operators={searchOperators}
            onChange={(boxes, ops) => {
              setSearchBoxes(boxes);
              setSearchOperators(ops);
            }}
          />

          <div
            ref={contentRowRef}
            style={{
              display: "flex",
              flexDirection: isMobileScreen ? "column" : "row",
              gap: 20,
              alignItems: "stretch",
              height: isMobileScreen ? "auto" : contentRowH ?? "calc(100vh - 120px)",
            }}
          >
            <div
              style={{
                width: isMobileScreen ? "100%" : 230,
                flexShrink: 0,
                display: "flex",
                flexDirection: "column",
                minHeight: 0,
              }}
            >
              <FilterBar
                generationOptions={filterOptions.generations}
                blockOptions={filterOptions.blocks}
                categoryOptions={filterOptions.types}
                boardExamOptions={filterOptions.boardExams}
                selectedGeneration={selectedGeneration}
                selectedBlock={selectedBlock}
                selectedCategory={selectedCategory}
                selectedBoardExam={selectedBoardExam}
                onGenerationChange={setSelectedGeneration}
                onBlockChange={setSelectedBlock}
                onCategoryChange={setSelectedCategory}
                onBoardExamChange={setSelectedBoardExam}
                isMobile={isMobileScreen}
                selectedYear={selectedYear}
                onYearChange={setSelectedYear}
                onShareLink={handleCopyLink}
                shareCopied={linkCopied}
                shareSearchCount={searchBoxes.filter((b) => b.term.trim() !== "").length}
                fillHeight
              />
            </div>

            <div
              style={{
                flex: 1,
                minWidth: 0,
                minHeight: 0,
                width: isMobileScreen ? "100%" : "auto",
                display: "flex",
                flexDirection: "column",
              }}
            >
              {isLoading && (
                <div className="flex justify-center items-center py-12">
                  <RefreshCcw className="w-6 h-6 text-[#E5007D] animate-spin mr-2" />
                  <div className="text-slate-600">Loading...</div>
                </div>
              )}
              {!isLoading && loadingYears.length > 0 && (
                <div className="flex flex-col gap-1 py-3">
                  <div className="flex items-center">
                    <RefreshCcw className="w-5 h-5 text-[#E5007D] animate-spin mr-2" />
                    <div className="text-slate-600">
                      Loading {loadingYears.map((y) => (y === "other" ? "other" : `ปี ${y}`)).join(", ")}...
                    </div>
                  </div>
                  {loadedYears.length > 0 && (
                    <div className="text-xs text-slate-400 ml-7">
                      โหลดไปแล้ว: {loadedYears.map((y) => (y === "other" ? "other" : `ปี ${y}`)).join(", ")}
                    </div>
                  )}
                </div>
              )}
              {/* ── Count row + view toggle ── */}
              {!isLoading && (
                <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                  <span className="text-xs text-slate-400 truncate">
                    พบ {filteredItems.length} รายการ จาก {groupedBySubject.length} วิชา
                  </span>
                  <div className="flex items-center rounded-lg border border-slate-200 overflow-hidden shrink-0">
                    <button
                      onClick={() => setViewMode("grid")}
                      className="flex items-center justify-center px-2.5 py-1.5 transition-colors"
                      style={{
                        background: viewMode === "grid" ? "#E5007D" : "white",
                        color: viewMode === "grid" ? "white" : "#94A3B8",
                      }}
                      title="Grid view"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setViewMode("list")}
                      className="flex items-center justify-center px-2.5 py-1.5 transition-colors"
                      style={{
                        background: viewMode === "list" ? "#E5007D" : "white",
                        color: viewMode === "list" ? "white" : "#94A3B8",
                      }}
                      title="List view"
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {!isLoading &&
                (groupedBySubject.length > 0
                  ? (
                    <Virtuoso
                      // Desktop: fill the rest of the column (it scrolls on its own); mobile keeps 70vh.
                      style={isMobileScreen ? { height: "70vh", width: "100%" } : { flex: "1 1 0", minHeight: 0, width: "100%" }}
                      data={groupedBySubject}
                      itemContent={(index, { subject, items }) => (
                        <SubjectCard
                          key={subject}
                          subject={subject}
                          items={items}
                          isAdmin={isAdmin}
                          knownTypes={knownDocTypes}
                          viewMode={viewMode}
                          onEdit={(item) => {
                            setEditingItem({ id: item.id, fileName: item.block_name, generation: item.generation, block: item.block, category: item.category, driveLink: item.drive_link, thumbnail: item.thumbnail });
                            setEditDialogOpen(true);
                          }}
                          onDelete={(item) => {
                            setDeletingItem({ id: item.id, name: item.block_name });
                            setDeleteDialogOpen(true);
                          }}
                        />
                      )}
                    />
                  )
                  : (
                    <div className="text-center py-20 bg-white rounded-xl border border-dashed border-slate-300">
                      <br />
                      <Search className="w-12 h-12 text-slate-300 mx-auto " />
                      <h3 className="text-slate-900 font-medium ">No resources found</h3>
                      <p className="text-slate-500 text-sm">Try adjusting your filters.</p>
                      <br />
                    </div>
                  ))}
            </div>
          </div>

          <AddResourceDialog open={addDialogOpen} onOpenChange={setAddDialogOpen} onSubmit={handleAdd} />
          <EditResourceDialog open={editDialogOpen} onOpenChange={setEditDialogOpen} onSubmit={handleEdit} initialData={editingItem ?? undefined} />
          <DeleteConfirmDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen} onConfirm={handleDelete} itemName={deletingItem?.name ?? ""} />
        </div>
      </FolderReclassifyContext.Provider>
    </FolderSettingsProvider>
  );
}