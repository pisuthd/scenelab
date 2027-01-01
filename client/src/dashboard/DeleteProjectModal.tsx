import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Trash2 } from "lucide-react";
import { api } from "../api";

export default function DeleteProjectModal({
  project,
  requireTyping = false,
  onClose,
  onDeleted,
}: {
  project: { id: string; name: string };
  requireTyping?: boolean;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const canDelete = !busy && (!requireTyping || typed.trim() === project.name.trim());

  const remove = async () => {
    if (!canDelete) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteProject(project.id);
      onDeleted?.();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        className="dash-modal-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !busy) onClose();
        }}
      >
        <motion.div
          className="dash-modal dash-delete-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Delete project"
          initial={{ opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.16 }}
        >
          <div className="dash-delete-head">
            <span className="dash-delete-icon" aria-hidden="true">
              <Trash2 size={18} />
            </span>
            <h2>Delete project</h2>
          </div>
          <p>
            This permanently deletes <strong>{project.name}</strong> — its scenes, takes, references and cut. Your
            studio media disk and other projects stay.
          </p>
          {requireTyping ? (
            <label>
              <span>
                Type <strong>{project.name}</strong> to confirm
              </span>
              <input
                autoFocus
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder={project.name}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void remove();
                }}
              />
            </label>
          ) : null}
          {error ? <p className="dash-error">{error}</p> : null}
          <div className="dash-modal-actions">
            <button type="button" className="dash-btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className="dash-btn dash-btn-danger-solid"
              disabled={!canDelete}
              onClick={() => void remove()}
            >
              {busy ? <Loader2 size={13} className="dash-spin" /> : <Trash2 size={13} />}
              {busy ? "Deleting…" : "Delete project"}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
