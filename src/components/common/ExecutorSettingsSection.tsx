import { useState } from "react";
import type { ThinkingLevel } from "../../pi/protocol";
import { usePiStore } from "../../store/usePiStore";
import { useWorkflowStore } from "../../store/useWorkflowStore";
import { useTheme } from "../../styles/theme";
import { ACTIVE_PI_EXECUTOR_ID } from "../../workflow/executors";

const THINKING_OPTIONS: Array<{ value: "" | ThinkingLevel; label: string }> = [
  { value: "", label: "Default thinking" },
  { value: "off", label: "off" },
  { value: "minimal", label: "minimal" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
];

/**
 * Workflow Executors & Auto-Commit manager rendered inside SettingsPanel.
 * Adapts to Vogue, Bauhaus, and Synthwave strictly via semantic tokens.
 */
export function ExecutorSettingsSection() {
  const { isVogue, isSynthwave } = useTheme();
  const piModels = usePiStore((s) => s.models);

  const executors = useWorkflowStore((s) => s.executors);
  const defaultExecutorId = useWorkflowStore((s) => s.defaultExecutorId);
  const autoCommitEnabled = useWorkflowStore((s) => s.autoCommitEnabled);
  const setDefaultExecutorId = useWorkflowStore((s) => s.setDefaultExecutorId);
  const setAutoCommitEnabled = useWorkflowStore((s) => s.setAutoCommitEnabled);
  const addExecutor = useWorkflowStore((s) => s.addExecutor);
  const removeExecutor = useWorkflowStore((s) => s.removeExecutor);
  const resetDefaultExecutors = useWorkflowStore((s) => s.resetDefaultExecutors);

  const [label, setLabel] = useState("");
  const [provider, setProvider] = useState("");
  const [modelId, setModelId] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState<"" | ThinkingLevel>("");
  const [formError, setFormError] = useState<string | null>(null);

  const handleQuickFillModel = (raw: string) => {
    if (!raw) return;
    const sep = raw.indexOf("::");
    if (sep <= 0) return;
    const prov = raw.slice(0, sep);
    const id = raw.slice(sep + 2);
    const matched = piModels.find((m) => m.provider === prov && m.id === id);
    setProvider(prov);
    setModelId(id);
    setLabel(matched ? matched.name : `${prov} · ${id}`);
    setFormError(null);
  };

  const handleAddExecutor = () => {
    const cleanProv = provider.trim();
    const cleanModel = modelId.trim();
    const cleanLabel = label.trim() || (cleanProv && cleanModel ? `${cleanProv} · ${cleanModel}` : "");

    if (!cleanProv || !cleanModel) {
      setFormError("Provider and Model ID are required (e.g. lmstudio + google/gemma-4-12b-qat).");
      return;
    }

    addExecutor({
      label: cleanLabel,
      provider: cleanProv,
      modelId: cleanModel,
      ...(thinkingLevel ? { thinkingLevel } : {}),
    });
    setLabel("");
    setProvider("");
    setModelId("");
    setThinkingLevel("");
    setFormError(null);
  };

  const sectionContainerClass = isSynthwave
    ? "py-5 flex flex-col gap-3"
    : isVogue
      ? "py-6 flex flex-col gap-3"
      : "border-2 border-rule-strong p-3 bg-surface-elevated flex flex-col gap-2.5";

  const headingClass = isSynthwave
    ? "theme-heading text-[12px] text-ink-muted"
    : isVogue
      ? "theme-label text-ink-muted"
      : "theme-label text-ink-soft";

  const itemCardClass = isSynthwave
    ? "p-2.5 rounded-control border border-rule bg-surface-subtle flex flex-col gap-1.5"
    : isVogue
      ? "p-2.5 border border-rule bg-surface-subtle flex flex-col gap-1.5"
      : "p-2 border border-rule bg-surface flex flex-col gap-1.5";

  const inputClass = isSynthwave
    ? "w-full px-2.5 py-1.5 rounded-control border border-rule-strong bg-surface text-ink placeholder:text-ink-muted font-mono text-caption focus:border-status-success focus-visible:outline-none"
    : isVogue
      ? "w-full px-2.5 py-1.5 border border-rule-strong bg-surface text-ink placeholder:text-ink-muted font-mono text-caption focus:border-ink focus-visible:outline-none"
      : "w-full px-2 py-1.5 border-2 border-rule-strong bg-surface-elevated text-ink placeholder:text-ink-muted font-mono text-caption focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

  const primaryBtnClass = isSynthwave
    ? "py-2 px-3 rounded-control border border-accent bg-surface text-ink theme-label hover:bg-accent hover:text-accent-ink theme-glow theme-interactive"
    : isVogue
      ? "py-2 px-3 border border-ink bg-ink text-accent-ink theme-label hover:bg-accent hover:border-accent theme-interactive"
      : "py-2 px-3 border-2 border-rule-strong bg-accent text-accent-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive";

  const secondaryBtnClass = isSynthwave
    ? "py-2 px-3 rounded-control border border-rule-strong bg-surface text-ink theme-label hover:border-status-success hover:text-status-success theme-interactive"
    : isVogue
      ? "py-2 px-3 border border-rule-strong bg-surface text-ink theme-label hover:border-ink hover:bg-ink hover:text-accent-ink theme-interactive"
      : "py-2 px-3 border-2 border-rule-strong bg-surface text-ink theme-label hover:bg-ink hover:text-accent-ink theme-interactive";

  return (
    <div className={sectionContainerClass}>
      <div className="flex items-center justify-between gap-2">
        <div className={headingClass}>WORKFLOW EXECUTORS</div>
        <span className="font-mono text-label text-ink-muted">{executors.length} profiles</span>
      </div>

      {/* Auto-Commit Toggle */}
      <div className="flex items-center justify-between gap-2 py-1.5 border-y border-rule">
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="theme-label text-ink">AUTO-COMMIT ON PASS</span>
          <span className="text-[11px] text-ink-muted leading-snug">
            Commit code changes after step passes verify & review
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoCommitEnabled}
          onClick={() => setAutoCommitEnabled(!autoCommitEnabled)}
          className={`px-2.5 py-1 rounded-control border theme-label shrink-0 theme-interactive ${
            autoCommitEnabled
              ? isSynthwave
                ? "border-status-success text-status-success bg-surface-raised"
                : "border-ink bg-ink text-accent-ink"
              : "border-rule bg-surface text-ink-muted hover:text-ink"
          }`}
        >
          {autoCommitEnabled ? "ON" : "OFF"}
        </button>
      </div>

      {/* Default Executor Selector */}
      <div className="flex flex-col gap-1">
        <label htmlFor="workflow-default-executor" className="theme-label text-ink-muted">
          DEFAULT STEP EXECUTOR
        </label>
        <select
          id="workflow-default-executor"
          value={defaultExecutorId}
          onChange={(e) => setDefaultExecutorId(e.target.value)}
          className={inputClass}
        >
          {executors.map((exec) => (
            <option key={exec.id} value={exec.id}>
              {exec.label}
              {exec.provider && exec.modelId ? ` (${exec.provider}/${exec.modelId})` : ""}
            </option>
          ))}
        </select>
      </div>

      {/* Configured Executor List */}
      <div className="flex flex-col gap-1.5">
        {executors.map((exec) => {
          const isDefault = exec.id === defaultExecutorId;
          const isBuiltIn = exec.id === ACTIVE_PI_EXECUTOR_ID || Boolean(exec.builtIn);
          return (
            <div key={exec.id} className={itemCardClass}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-caption font-medium text-ink break-words">
                      {exec.label}
                    </span>
                    {isDefault && (
                      <span
                        className={`theme-label px-1.5 py-0.5 rounded-control border ${
                          isSynthwave
                            ? "border-status-success text-status-success bg-surface"
                            : "border-ink bg-ink text-accent-ink"
                        }`}
                      >
                        DEFAULT
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-ink-muted break-all">
                    {exec.provider && exec.modelId
                      ? `${exec.provider}/${exec.modelId}`
                      : "Follows current Pi model"}
                    {exec.thinkingLevel ? ` · thinking:${exec.thinkingLevel}` : ""}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!isDefault && (
                    <button
                      type="button"
                      onClick={() => setDefaultExecutorId(exec.id)}
                      className="px-1.5 py-0.5 rounded-control border border-rule bg-surface text-ink-muted hover:text-ink hover:border-ink theme-label theme-interactive"
                      title="Set as default executor"
                    >
                      USE
                    </button>
                  )}
                  {!isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => removeExecutor(exec.id)}
                      aria-label={`Remove executor ${exec.label}`}
                      className="px-1.5 py-0.5 rounded-control border border-rule bg-surface text-status-error hover:bg-status-error hover:text-status-error-ink theme-label theme-interactive"
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add New Executor Form */}
      <div className="pt-2 border-t border-rule flex flex-col gap-2">
        <div className="theme-label text-ink-muted">ADD EXECUTOR PROFILE</div>

        {piModels.length > 0 && (
          <select
            aria-label="Quick-fill from available Pi models"
            defaultValue=""
            onChange={(e) => {
              handleQuickFillModel(e.target.value);
              e.target.value = "";
            }}
            className={inputClass}
          >
            <option value="">Quick-fill from Pi models ({piModels.length})…</option>
            {piModels.map((m) => (
              <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                {m.name} — {m.provider}/{m.id}
              </option>
            ))}
          </select>
        )}

        <input
          type="text"
          aria-label="Executor label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Label (e.g. LM Studio · Qwen Coder)"
          className={inputClass}
        />

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            aria-label="Executor provider"
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="provider (lmstudio)"
            className={inputClass}
          />
          <select
            aria-label="Executor thinking level"
            value={thinkingLevel}
            onChange={(e) => setThinkingLevel(e.target.value as "" | ThinkingLevel)}
            className={inputClass}
          >
            {THINKING_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <input
          type="text"
          aria-label="Executor model ID"
          value={modelId}
          onChange={(e) => {
            setModelId(e.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="modelId (google/gemma-4-12b-qat)"
          className={inputClass}
        />

        {formError && (
          <div className="text-caption text-status-error leading-snug">{formError}</div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button type="button" onClick={handleAddExecutor} className={primaryBtnClass}>
            ADD EXECUTOR
          </button>
          <button type="button" onClick={resetDefaultExecutors} className={secondaryBtnClass}>
            RESET LIST
          </button>
        </div>
      </div>
    </div>
  );
}
