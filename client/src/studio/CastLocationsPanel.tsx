import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  ImagePlus,
  Loader2,
  Lock,
  MapPin,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { api, assetUrl, type Element, type Scene } from "../api";
import { DEFAULT_IMAGE_MODEL, IMAGE_MODELS } from "../models";
import { elementGradient } from "../dashboard/visuals";

type ElementFilter = Element["type"];

const FILTERS: Array<{ key: ElementFilter; label: string }> = [
  { key: "character", label: "Cast" },
  { key: "location", label: "Places" },
  { key: "prop", label: "Props" },
];

const TYPE_META: Record<Element["type"], { label: string; hint: string; icon: ReactNode }> = {
  character: { label: "Character", hint: "Cast member", icon: <User size={15} /> },
  location: { label: "Location", hint: "Place", icon: <MapPin size={15} /> },
  prop: { label: "Prop", hint: "Object", icon: <Package size={15} /> },
};

function refUrl(element: Element, ref: string): string {
  return /^https?:\/\//.test(ref) ? ref : assetUrl(element.projectId, ref);
}

function ElementThumb({ element, icon }: { element: Element; icon: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const cover = element.refs[0];
  return (
    <div className="sv-element-thumb" style={{ background: cover && !broken ? undefined : elementGradient(element.type, element.id) }}>
      {cover && !broken ? (
        <img src={refUrl(element, cover)} alt={element.name} onError={() => setBroken(true)} />
      ) : (
        icon
      )}
    </div>
  );
}

export default function CastLocationsPanel({
  projectId,
  elements,
  scenes,
  selectedScene,
  collapsed,
  onCollapse,
  busy,
  creditCents,
  onGenerateRef,
  onSelectScene,
  onAddElement,
}: {
  projectId: string;
  elements: Element[];
  scenes: Scene[];
  selectedScene: string;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  busy: string;
  creditCents: number;
  onGenerateRef: (element: Element) => Promise<boolean>;
  onSelectScene: (sceneId: string) => void;
  onAddElement: (input: { type: Element["type"]; name: string; look: string }) => Promise<boolean>;
}) {
  const [filter, setFilter] = useState<ElementFilter>("character");
  const [modalOpen, setModalOpen] = useState(false);
  const [type, setType] = useState<Element["type"]>("character");
  const [name, setName] = useState("");
  const [look, setLook] = useState("");
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState("");
  const [refTarget, setRefTarget] = useState<Element | null>(null);
  const [refModel, setRefModel] = useState(DEFAULT_IMAGE_MODEL);
  const [refBusy, setRefBusy] = useState(false);
  const [refError, setRefError] = useState("");

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeModal();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  useEffect(() => {
    if (!refTarget) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRefModal();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [refTarget]);

  const openModal = () => {
    setType("character");
    setName("");
    setLook("");
    setFormError("");
    setModalOpen(true);
  };

  const closeModal = () => {
    if (adding) return;
    setModalOpen(false);
  };

  const openRefModal = (element: Element) => {
    setRefTarget(element);
    setRefModel(DEFAULT_IMAGE_MODEL);
    setRefError("");
  };

  const closeRefModal = () => {
    if (refBusy) return;
    setRefTarget(null);
  };

  const confirmRef = async () => {
    if (!refTarget || refBusy) return;
    setRefBusy(true);
    setRefError("");
    try {
      const ok = await onGenerateRef(refTarget);
      if (ok) setRefTarget(null);
      else setRefError("Reference generation failed. Please try again.");
    } catch (cause) {
      setRefError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefBusy(false);
    }
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    setFormError("");
    try {
      const ok = await onAddElement({ type, name: trimmed, look: look.trim() });
      if (ok) {
        setModalOpen(false);
        setName("");
        setLook("");
      } else {
        setFormError("Could not add the element. Please try again.");
      }
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setAdding(false);
    }
  };

  const activeTypes: Element["type"][] = [filter];
  const visibleCount = elements.filter((element) => element.type === filter).length;
  const refCost = 1;
  const insufficientCredits = creditCents < refCost;
  const balanceAfter = Math.max(0, creditCents - refCost) / 100;

  return (
    <>
      <aside className={`sv-panel sv-elements ${collapsed ? "sv-elements-collapsed" : ""}`}>
        {collapsed ? (
          <div className="sv-elements-closed">
            <button type="button" className="sv-iconbtn" onClick={() => onCollapse(false)} aria-label="Expand cast and locations">
              <PanelLeftOpen size={16} />
            </button>
            <span className="sv-label sv-vertical">Cast &amp; locations</span>
          </div>
        ) : (
          <div className="sv-elements-open">
            <div className="sv-cast-head">
              <h2>
                Cast &amp; locations <span className="sv-cast-count mono">{elements.length}</span>
              </h2>
              <div className="sv-cast-head-actions">
                <button type="button" className="sv-cast-add" onClick={openModal} aria-label="Add element" title="Add element">
                  <Plus size={14} />
                </button>
                <button type="button" className="sv-iconbtn" onClick={() => onCollapse(true)} aria-label="Collapse cast and locations">
                  <PanelLeftClose size={16} />
                </button>
              </div>
            </div>

            <div className="sv-cast-tabs" role="tablist" aria-label="Filter cast and locations">
              {FILTERS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.key}
                  className={`sv-cast-tab ${filter === item.key ? "on" : ""}`}
                  onClick={() => setFilter(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="sv-scroll sv-element-list">
              {activeTypes.map((groupType) => {
                const rows = elements.filter((element) => element.type === groupType);
                if (rows.length === 0) return null;
                const Icon = groupType === "character" ? User : groupType === "location" ? MapPin : Package;
                const groupLabel = groupType === "character" ? "Characters" : groupType === "location" ? "Locations" : "Props";
                return (
                  <div key={groupType}>
                    <div className="sv-label sv-group-label">{groupLabel}</div>
                    {rows.map((element) => {
                      const refGenerating = busy === `ref-${element.id}`;
                      const usedIn = scenes.filter(
                        (row) =>
                          row.cast.includes(element.id) ||
                          row.location === element.token ||
                          row.location === element.name,
                      );
                      return (
                        <div className="sv-element" key={element.id}>
                          <ElementThumb element={element} icon={<Icon size={18} />} />
                          <div className="sv-element-body">
                            <div className="sv-element-name">
                              <span className="sv-element-title">{element.name}</span>
                            </div>
                            <div className="sv-element-look muted">{element.look || "No look description yet."}</div>
                            <div className="sv-element-meta">
                              {usedIn.map((row) => (
                                <button
                                  key={row.id}
                                  type="button"
                                  className={`sv-chip ${row.id === selectedScene ? "sv-chip-active" : ""}`}
                                  onClick={() => onSelectScene(row.id)}
                                  aria-label={`${element.name}: select scene ${scenes.indexOf(row) + 1}`}
                                >
                                  S{scenes.indexOf(row) + 1}
                                </button>
                              ))}
                              <span className="sv-element-status">
                                {refGenerating ? (
                                  <span className="sv-text-amber mono">generating…</span>
                                ) : element.refs.length > 0 ? (
                                  <span className="sv-text-ready mono">ready</span>
                                ) : (
                                  <span className="sv-muted mono">no ref</span>
                                )}
                                <button
                                  type="button"
                                  className="sv-ref-btn"
                                  disabled={refGenerating}
                                  onClick={() => openRefModal(element)}
                                  title={`${element.refs.length ? "Regenerate" : "Generate"} reference · $0.01`}
                                  aria-label={`${element.refs.length ? "Regenerate" : "Generate"} reference for ${element.name}`}
                                >
                                  {refGenerating ? (
                                    <Loader2 size={11} className="sv-spin" />
                                  ) : element.refs.length > 0 ? (
                                    <Sparkles size={11} />
                                  ) : (
                                    <ImagePlus size={11} />
                                  )}
                                </button>
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              {visibleCount === 0 ? (
                <p className="sv-muted sv-empty-note">
                  {elements.length === 0
                    ? "No elements yet. Ask the Director or add one below."
                    : `No ${filter === "character" ? "cast" : filter === "location" ? "places" : "props"} yet.`}
                </p>
              ) : null}
            </div>

          </div>
        )}
      </aside>

      <AnimatePresence>
        {modalOpen ? (
          <motion.div
            className="sv-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={(event) => {
              if (event.target === event.currentTarget) closeModal();
            }}
          >
            <motion.div
              className="sv-modal sv-cast-modal"
              role="dialog"
              aria-modal="true"
              aria-label="Add to cast and locations"
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.16 }}
            >
              <div className="sv-cast-modal-head">
                <h2>Add to cast &amp; locations</h2>
                <button type="button" className="sv-iconbtn" onClick={closeModal} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <p className="sv-modal-desc">Keep the same face, place or prop consistent across every scene.</p>

              <div className="sv-cast-types" role="group" aria-label="Element type">
                {(["character", "location", "prop"] as const).map((option) => {
                  const meta = TYPE_META[option];
                  return (
                    <button
                      key={option}
                      type="button"
                      className={`sv-cast-type-card ${type === option ? "on" : ""}`}
                      aria-pressed={type === option}
                      onClick={() => setType(option)}
                    >
                      <span className="sv-cast-type-icon">{meta.icon}</span>
                      <strong>{meta.label}</strong>
                      <span>{meta.hint}</span>
                    </button>
                  );
                })}
              </div>

              <div className="sv-cast-form">
                <label>
                  <span>Name</span>
                  <input
                    autoFocus
                    value={name}
                    maxLength={80}
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void submit();
                    }}
                    placeholder="e.g. Mira"
                  />
                </label>
                <label>
                  <span>Look / description</span>
                  <textarea
                    rows={2}
                    value={look}
                    maxLength={400}
                    onChange={(event) => setLook(event.target.value)}
                    placeholder="Wardrobe, features, mood, materials…"
                  />
                </label>
              </div>

              {formError ? <p className="sv-error">{formError}</p> : null}

              <div className="sv-cast-form-actions">
                <span className="sv-cast-form-hint">Reference image can be generated next.</span>
                <button type="button" className="sv-btn" onClick={closeModal} disabled={adding}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-primary"
                  disabled={adding || !name.trim()}
                  onClick={() => void submit()}
                >
                  {adding ? <Loader2 size={13} className="sv-spin" /> : null}
                  {adding ? "Creating…" : "Create element"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {refTarget ? (
          <motion.div
            className="sv-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={(event) => {
              if (event.target === event.currentTarget) closeRefModal();
            }}
          >
            <motion.div
              className="sv-modal sv-cast-modal"
              role="dialog"
              aria-modal="true"
              aria-label={refTarget.refs.length ? "Regenerate reference" : "Generate reference"}
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.16 }}
            >
              <div className="sv-cast-modal-head">
                <h2>{refTarget.refs.length ? "Regenerate reference" : "Generate reference"}</h2>
                <button type="button" className="sv-iconbtn" onClick={closeRefModal} disabled={refBusy} aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <p className="sv-modal-desc">
                Create a reference image for <strong>{refTarget.name}</strong> using the same look across every scene.
              </p>

              <div className="sv-ref-preview">
                <ElementThumb
                  element={refTarget}
                  icon={refTarget.type === "character" ? <User size={18} /> : refTarget.type === "location" ? <MapPin size={18} /> : <Package size={18} />}
                />
                <div>
                  <strong>{refTarget.name}</strong>
                  <span>{refTarget.look || "No look description yet."}</span>
                </div>
              </div>

              <div className="sv-ref-label mono">Image model</div>
              <div className="sv-ref-models" role="listbox" aria-label="Image model">
                {IMAGE_MODELS.map((model) => {
                  const selected = model.id === refModel;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={!model.enabled || refBusy}
                      className={`sv-ref-model ${selected ? "on" : ""}`}
                      onClick={() => {
                        if (model.enabled) setRefModel(model.id);
                      }}
                    >
                      <span className="sv-ref-model-main">
                        <strong>{model.name}</strong>
                        {!model.enabled ? <span className="sv-ref-model-tag">Soon</span> : null}
                      </span>
                      <span className="sv-ref-model-side">
                        <span className="mono">{model.price}</span>
                        {model.enabled ? selected ? <Check size={12} /> : null : <Lock size={11} />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="sv-ref-model-note">Muse Image 2 is used today — more image models coming soon.</p>

              <div className="sv-ref-cost">
                <div>
                  <span>Cost</span>
                  <strong>$0.01 (1 credit)</strong>
                </div>
                <div>
                  <span>Balance</span>
                  <strong>
                    ${(creditCents / 100).toFixed(2)} → ${balanceAfter.toFixed(2)}
                  </strong>
                </div>
              </div>

              {insufficientCredits ? (
                <p className="sv-error">Not enough credits to generate a reference image.</p>
              ) : refError ? (
                <p className="sv-error">{refError}</p>
              ) : null}

              <div className="sv-cast-form-actions">
                <button type="button" className="sv-btn" onClick={closeRefModal} disabled={refBusy}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-primary"
                  disabled={refBusy || insufficientCredits}
                  onClick={() => void confirmRef()}
                >
                  {refBusy ? <Loader2 size={13} className="sv-spin" /> : <Sparkles size={13} />}
                  {refBusy ? "Generating…" : `${refTarget.refs.length ? "Regenerate" : "Generate"} · $0.01`}
                </button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
