import { useEffect, useMemo, useRef, useState } from "react";
import { usePiStore } from "../../store/usePiStore";
import { useTheme } from "../../styles/theme";

function sameSelection(a: string[] | null, b: string[] | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export function SkillsMenu() {
  const { isVogue, isSynthwave } = useTheme();
  const skillsDir = usePiStore((s) => s.skillsDir);
  const availableSkills = usePiStore((s) => s.availableSkills);
  const selectedSkillPaths = usePiStore((s) => s.selectedSkillPaths);
  const isStreaming = usePiStore((s) => s.isStreaming);
  const refreshSkills = usePiStore((s) => s.refreshSkills);
  const applySelectedSkills = usePiStore((s) => s.applySelectedSkills);

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(selectedSkillPaths);
  const [applying, setApplying] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(selectedSkillPaths);
    }
  }, [open, selectedSkillPaths]);

  useEffect(() => {
    const onDocMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, []);

  const allPaths = useMemo(() => availableSkills.map((s) => s.path), [availableSkills]);
  const isDirty = !sameSelection(draft, selectedSkillPaths);

  const isSkillChecked = (path: string): boolean => {
    if (draft === null) return true;
    return draft.includes(path);
  };

  const toggleSkill = (path: string) => {
    setDraft((prev) => {
      const base = prev === null ? allPaths : prev;
      if (base.includes(path)) {
        return base.filter((p) => p !== path);
      }
      return [...base, path];
    });
  };

  const handleSelectAll = () => setDraft([...allPaths]);
  const handleSelectNone = () => setDraft([]);
  const handleSetAuto = () => setDraft(null);

  const handleApply = async () => {
    if (isStreaming || applying) return;
    setApplying(true);
    try {
      await applySelectedSkills(draft);
      setOpen(false);
    } finally {
      setApplying(false);
    }
  };

  const totalCount = availableSkills.length;
  const activeCount = selectedSkillPaths === null ? totalCount : selectedSkillPaths.length;
  const triggerBadge =
    selectedSkillPaths === null
      ? totalCount > 0
        ? `ALL (${totalCount})`
        : "AUTO"
      : `${activeCount}/${totalCount}`;

  const draftSummary =
    draft === null
      ? "Auto discovery (default)"
      : draft.length === 0
        ? "None (--no-skills)"
        : `${draft.length} of ${totalCount} selected`;

  // =========================================================================
  // Synthwave 1984 Skills Popover
  // =========================================================================
  if (isSynthwave) {
    return (
      <div ref={menuRef} className="relative flex items-center shrink-0">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="dialog"
          title={`Skills (${skillsDir}) — click to select which skills Pi loads`}
          className={`flex items-center gap-1 py-1 theme-label theme-interactive ${
            selectedSkillPaths !== null
              ? "text-status-success"
              : "text-ink hover:text-status-success"
          }`}
        >
          <span>SKILLS</span>
          <span className="font-mono text-label tracking-normal text-ink-muted">
            {triggerBadge}
          </span>
          <span className="text-ink-muted shrink-0" aria-hidden="true">
            ▾
          </span>
        </button>

        {open && (
          <div
            role="dialog"
            aria-label="Select Pi skills"
            className="absolute right-0 top-full mt-2.5 w-96 max-w-[calc(100vw-1rem)] bg-surface-raised border border-rule-strong rounded-control z-50 flex flex-col"
          >
            <div className="px-3.5 py-2.5 border-b border-rule flex items-center justify-between gap-2">
              <span className="theme-heading text-[11px] text-ink">
                SKILLS · {String(totalCount).padStart(2, "0")}
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="theme-label text-ink-soft hover:text-status-success theme-interactive"
                >
                  ALL
                </button>
                <button
                  type="button"
                  onClick={handleSelectNone}
                  className="theme-label text-ink-soft hover:text-accent theme-interactive"
                >
                  NONE
                </button>
                <button
                  type="button"
                  onClick={handleSetAuto}
                  title="Use Pi default auto-discovery"
                  className={`theme-label theme-interactive ${
                    draft === null ? "text-status-success" : "text-ink-soft hover:text-status-success"
                  }`}
                >
                  AUTO
                </button>
                <button
                  type="button"
                  onClick={() => void refreshSkills()}
                  title={`Rescan ${skillsDir}`}
                  aria-label="Rescan skills directory"
                  className="text-caption text-ink-soft hover:text-status-success theme-interactive"
                >
                  ↻
                </button>
              </div>
            </div>

            <div className="px-3.5 py-1.5 border-b border-rule bg-surface font-mono text-label text-ink-muted truncate">
              {skillsDir}
            </div>

            {availableSkills.length === 0 ? (
              <div className="px-3.5 py-5 font-mono text-caption text-ink-muted">
                No SKILL.md entries found in {skillsDir}.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-rule">
                {availableSkills.map((skill) => {
                  const checked = isSkillChecked(skill.path);
                  return (
                    <button
                      key={skill.path}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleSkill(skill.path)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-start gap-3 theme-interactive ${
                        checked
                          ? "bg-surface-subtle"
                          : "bg-surface-raised hover:bg-surface-subtle"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex items-center justify-center w-3.5 h-3.5 rounded-control border shrink-0 text-[10px] leading-none font-bold ${
                          checked
                            ? draft === null
                              ? "border-status-success bg-status-success text-status-success-ink"
                              : "border-accent bg-accent text-accent-ink"
                            : "border-rule-strong bg-surface text-transparent"
                        }`}
                      >
                        ✓
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                        <span
                          className={`theme-label truncate ${
                            checked ? "text-ink" : "text-ink-muted"
                          }`}
                        >
                          {skill.name}
                        </span>
                        {skill.description && (
                          <span className="text-caption text-ink-muted line-clamp-2 leading-snug">
                            {skill.description}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="px-3.5 py-2.5 border-t border-rule bg-surface flex items-center justify-between gap-3">
              <span className="font-mono text-label text-ink-muted truncate">
                {isStreaming ? "Wait for run to finish" : draftSummary}
              </span>
              <button
                type="button"
                disabled={!isDirty || isStreaming || applying}
                onClick={() => void handleApply()}
                className={`px-3.5 py-1.5 rounded-control border theme-label theme-interactive shrink-0 ${
                  !isDirty || isStreaming || applying
                    ? "border-rule bg-surface-subtle text-ink-muted cursor-not-allowed"
                    : "border-accent bg-surface-raised text-ink hover:bg-accent hover:text-accent-ink theme-glow"
                }`}
              >
                {applying ? "APPLYING…" : "APPLY"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // Vogue Editorial Skills Popover
  // =========================================================================
  if (isVogue) {
    return (
      <div ref={menuRef} className="relative flex items-center shrink-0">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-haspopup="dialog"
          title={`Skills (${skillsDir}) — click to select which skills Pi loads`}
          className={`flex items-center gap-1 py-1 theme-label theme-interactive ${
            selectedSkillPaths !== null ? "text-accent" : "text-ink hover:text-accent"
          }`}
        >
          <span>SKILLS</span>
          <span className="font-mono text-label tracking-normal text-ink-muted">
            {triggerBadge}
          </span>
          <span className="text-ink-muted shrink-0" aria-hidden="true">
            ▾
          </span>
        </button>

        {open && (
          <div
            role="dialog"
            aria-label="Select Pi skills"
            className="absolute right-0 top-full mt-3 w-96 max-w-[calc(100vw-1rem)] bg-surface border border-rule-strong z-50 flex flex-col"
          >
            {/* Header */}
            <div className="px-4 py-2.5 border-b border-rule flex items-center justify-between gap-2">
              <span className="theme-label text-ink-muted">
                SKILLS · {String(totalCount).padStart(2, "0")}
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="theme-label text-ink-soft hover:text-accent theme-interactive"
                >
                  ALL
                </button>
                <button
                  type="button"
                  onClick={handleSelectNone}
                  className="theme-label text-ink-soft hover:text-accent theme-interactive"
                >
                  NONE
                </button>
                <button
                  type="button"
                  onClick={handleSetAuto}
                  title="Use Pi default auto-discovery"
                  className={`theme-label theme-interactive ${
                    draft === null ? "text-accent" : "text-ink-soft hover:text-accent"
                  }`}
                >
                  AUTO
                </button>
                <button
                  type="button"
                  onClick={() => void refreshSkills()}
                  title={`Rescan ${skillsDir}`}
                  aria-label="Rescan skills directory"
                  className="text-caption text-ink-soft hover:text-accent theme-interactive"
                >
                  ↻
                </button>
              </div>
            </div>

            {/* Directory Path */}
            <div className="px-4 py-1.5 border-b border-rule bg-surface-subtle font-mono text-label text-ink-muted truncate">
              {skillsDir}
            </div>

            {/* Skills List */}
            {availableSkills.length === 0 ? (
              <div className="px-4 py-5 font-mono text-caption text-ink-muted">
                No SKILL.md entries found in {skillsDir}.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-rule">
                {availableSkills.map((skill) => {
                  const checked = isSkillChecked(skill.path);
                  return (
                    <button
                      key={skill.path}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() => toggleSkill(skill.path)}
                      className={`w-full text-left px-4 py-2.5 flex items-start gap-3 theme-interactive ${
                        checked ? "bg-surface-subtle" : "bg-surface hover:bg-surface-subtle"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 inline-flex items-center justify-center w-3.5 h-3.5 border shrink-0 text-[10px] leading-none ${
                          checked
                            ? draft === null
                              ? "border-ink bg-ink text-accent-ink"
                              : "border-accent bg-accent text-accent-ink"
                            : "border-rule-strong bg-surface text-transparent"
                        }`}
                      >
                        ✓
                      </span>
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                        <span
                          className={`font-display text-[15px] leading-snug truncate ${
                            checked ? "text-ink" : "text-ink-muted"
                          }`}
                        >
                          {skill.name}
                        </span>
                        {skill.description && (
                          <span className="text-caption text-ink-muted line-clamp-2 leading-snug">
                            {skill.description}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Footer */}
            <div className="px-4 py-2.5 border-t border-rule bg-surface flex items-center justify-between gap-3">
              <span className="font-mono text-label text-ink-muted truncate">
                {isStreaming ? "Wait for run to finish" : draftSummary}
              </span>
              <button
                type="button"
                disabled={!isDirty || isStreaming || applying}
                onClick={() => void handleApply()}
                className={`px-3.5 py-1.5 border theme-label theme-interactive shrink-0 ${
                  !isDirty || isStreaming || applying
                    ? "border-rule bg-surface-subtle text-ink-muted cursor-not-allowed"
                    : "border-ink bg-ink text-accent-ink hover:bg-accent hover:border-accent"
                }`}
              >
                {applying ? "APPLYING…" : "APPLY"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // Bauhaus 1923 Skills Popover
  // =========================================================================
  return (
    <div ref={menuRef} className="relative flex items-stretch border-r-2 border-rule-strong shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`Skills (${skillsDir}) — click to select which skills Pi loads`}
        className={`px-2.5 sm:px-3 flex items-center gap-2 theme-interactive ${
          selectedSkillPaths !== null
            ? "bg-accent-soft text-ink hover:bg-ink hover:text-accent-ink"
            : "bg-surface text-ink hover:bg-ink hover:text-accent-ink"
        }`}
      >
        <span className="theme-label hidden md:inline shrink-0">SKILLS</span>
        <span className="font-mono text-caption">{triggerBadge}</span>
        <span className="theme-label shrink-0" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select Pi skills"
          className="absolute left-0 top-full mt-[-2px] w-96 max-w-[calc(100vw-1rem)] bg-surface-elevated border-2 border-rule-strong z-50 flex flex-col"
        >
          <div className="px-3 py-1.5 bg-ink text-accent-ink theme-label flex items-center justify-between gap-2">
            <span>SKILLS ({totalCount})</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSelectAll}
                className="px-1.5 py-0.5 bg-surface-elevated text-ink hover:bg-accent hover:text-accent-ink theme-interactive"
              >
                ALL
              </button>
              <button
                type="button"
                onClick={handleSelectNone}
                className="px-1.5 py-0.5 bg-surface-elevated text-ink hover:bg-status-error hover:text-status-error-ink theme-interactive"
              >
                NONE
              </button>
              <button
                type="button"
                onClick={handleSetAuto}
                className="px-1.5 py-0.5 bg-surface-elevated text-ink hover:bg-accent hover:text-accent-ink theme-interactive"
              >
                AUTO
              </button>
              <button
                type="button"
                onClick={() => void refreshSkills()}
                title={`Rescan ${skillsDir}`}
                aria-label="Rescan skills directory"
                className="px-1.5 py-0.5 bg-surface-elevated text-ink hover:bg-accent hover:text-accent-ink theme-interactive"
              >
                ↻
              </button>
            </div>
          </div>

          <div className="px-3 py-1 border-b border-rule bg-surface font-mono text-label text-ink-muted truncate">
            {skillsDir}
          </div>

          {availableSkills.length === 0 ? (
            <div className="px-3 py-3 font-mono text-caption text-ink-soft">
              No SKILL.md entries found in {skillsDir}.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-rule">
              {availableSkills.map((skill) => {
                const checked = isSkillChecked(skill.path);
                return (
                  <button
                    key={skill.path}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleSkill(skill.path)}
                    className={`w-full text-left px-3 py-2 flex items-start gap-2.5 theme-interactive ${
                      checked
                        ? "bg-accent-soft text-ink"
                        : "bg-surface-elevated text-ink-muted hover:bg-surface"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 inline-flex items-center justify-center w-4 h-4 border border-rule shrink-0 text-label font-bold ${
                        checked
                          ? "bg-accent text-accent-ink"
                          : "bg-surface text-transparent"
                      }`}
                    >
                      ✓
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <span className="theme-label text-caption text-ink truncate">
                        {skill.name}
                      </span>
                      {skill.description && (
                        <span className="font-mono text-label text-ink-soft line-clamp-2">
                          {skill.description}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="px-3 py-2 border-t-2 border-rule-strong bg-surface flex items-center justify-between gap-2">
            <span className="font-mono text-label text-ink-soft truncate">
              {isStreaming ? "Streaming…" : draftSummary}
            </span>
            <button
              type="button"
              disabled={!isDirty || isStreaming || applying}
              onClick={() => void handleApply()}
              className={`px-3 py-1 border-2 border-rule-strong theme-label theme-interactive shrink-0 ${
                !isDirty || isStreaming || applying
                  ? "bg-surface-subtle text-ink-muted cursor-not-allowed"
                  : "bg-accent text-accent-ink hover:bg-ink hover:text-accent-ink"
              }`}
            >
              {applying ? "APPLYING…" : "APPLY"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
