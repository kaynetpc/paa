import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/error-message";
import {
  validateDocument,
  validateIdea,
  validateIdentity,
  validateProfileUrl,
  type FieldErrors,
} from "../../lib/profile-form";
import {
  addProfileNote,
  clearProfileDocument,
  deleteProfileNote,
  extractProfileCv,
  extractProfileUrl,
  getProfile,
  readFileBase64,
  saveProfile,
  setProfileDocument,
} from "../../lib/tauri/profile";
import type { ProfileNote } from "../../types/profile";
import { Banner } from "../../ui/Banner";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { IconBack } from "../icons";
import { button, hint } from "./controls";

const DOCUMENTS = [
  { kind: "resume", label: "Resume" },
  { kind: "cv", label: "CV" },
  { kind: "portfolio", label: "Portfolio" },
] as const;

type DocumentDraft = {
  title: string;
  body: string;
};

type ProfileScreenProps = {
  onBack: () => void;
};

export function ProfileScreen({ onBack }: ProfileScreenProps) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [about, setAbout] = useState("");
  const [documents, setDocuments] = useState<Record<string, DocumentDraft>>({});
  const [notes, setNotes] = useState<ProfileNote[]>([]);
  const [idea, setIdea] = useState("");
  const [profileUrl, setProfileUrl] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let active = true;
    getProfile()
      .then((profile) => {
        if (!active) {
          return;
        }
        applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
        setStatus("ready");
      })
      .catch(() => {
        if (active) {
          setStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  function clearFeedback(keys: string[] = []) {
    setNotice("");
    setError("");
    if (keys.length > 0) {
      setFieldErrors((current) => {
        const next = { ...current };
        for (const key of keys) {
          delete next[key];
        }
        return next;
      });
    }
  }

  async function extractUrl() {
    const urlError = validateProfileUrl(profileUrl);
    if (urlError) {
      setFieldErrors((current) => ({ ...current, url: urlError }));
      setNotice("");
      setError(urlError);
      return;
    }
    clearFeedback(["url"]);
    setBusy("url");
    try {
      const extracted = await extractProfileUrl(profileUrl);
      if (extracted.email && email.trim() === "") {
        setEmail(extracted.email);
      }
      if (extracted.text) {
        setAbout(extracted.text);
      }
      setNotice("Page read. Review it, then save the profile.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function uploadCv(file: File) {
    clearFeedback();
    setBusy("cv-upload");
    try {
      const data = await readFileBase64(file);
      const extracted = await extractProfileCv(file.name, data);
      setDocuments((current) => ({
        ...current,
        cv: { title: extracted.title || file.name, body: extracted.text },
      }));
      if (extracted.email && email.trim() === "") {
        setEmail(extracted.email);
      }
      setNotice("CV read. Review it, then save it.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function saveIdentity() {
    const problems = validateIdentity(displayName, email, about);
    setFieldErrors((current) => ({ ...without(current, ["name", "email", "about"]), ...problems }));
    if (Object.keys(problems).length > 0) {
      setNotice("");
      setError("Fix the highlighted fields, then save again.");
      return;
    }
    clearFeedback();
    setBusy("profile");
    try {
      const profile = await saveProfile(displayName, email, about);
      applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
      setNotice("Profile saved.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function saveDocument(kind: string, label: string) {
    const draft = documents[kind] ?? { title: "", body: "" };
    const problems = validateDocument(draft.title, draft.body);
    const prefixed = prefixErrors(kind, problems);
    setFieldErrors((current) => ({ ...without(current, [`${kind}-title`, `${kind}-body`]), ...prefixed }));
    if (Object.keys(problems).length > 0) {
      setNotice("");
      setError(`Fix the ${label} fields, then save again.`);
      return;
    }
    clearFeedback();
    setBusy(kind);
    try {
      const profile = await setProfileDocument(kind, draft.title, draft.body);
      applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
      setNotice(`${label} saved.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function removeDocument(kind: string, label: string) {
    clearFeedback();
    setBusy(`${kind}-remove`);
    try {
      const profile = await clearProfileDocument(kind);
      applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
      setNotice(`${label} removed.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function addIdea() {
    const ideaError = validateIdea(idea);
    if (ideaError) {
      setFieldErrors((current) => ({ ...current, idea: ideaError }));
      setNotice("");
      setError(ideaError);
      return;
    }
    clearFeedback(["idea"]);
    setBusy("idea");
    try {
      const note = await addProfileNote(idea);
      setNotes((current) => [note, ...current]);
      setIdea("");
      setNotice("Idea saved.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function removeNote(id: string) {
    clearFeedback();
    try {
      await deleteProfileNote(id);
      setNotes((current) => current.filter((note) => note.id !== id));
      setNotice("Idea removed.");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
        <IconButton label="Back" onClick={onBack}>
          <IconBack />
        </IconButton>
        <h2 className="text-sm font-medium">PAA profile</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {status === "loading" && <p className="text-sm text-neutral-500">Loading profile…</p>}
        {status === "error" && <p className="text-sm text-neutral-500">The profile is unavailable.</p>}
        {status === "ready" && (
          <div className="flex flex-col gap-4">
            <FormStatus notice={notice} error={error} />
            <p className={hint}>
              This stays on this machine. New chats include a short excerpt when “Use PAA profile”
              is on in Settings. Each chat can turn it off. In a chat, say “update my PAA profile”
              and press Apply before anything is saved.
            </p>
            <Field
              label="Profile URL"
              value={profileUrl}
              placeholder="https://"
              error={fieldErrors.url}
              onChange={(event) => {
                setProfileUrl(event.target.value);
                clearFeedback(["url"]);
              }}
            />
            <Button
              variant="secondary"
              className="self-start"
              busy={busy === "url"}
              disabled={busy !== ""}
              onClick={() => void extractUrl()}
            >
              {busy === "url" ? "Reading page…" : "Extract from URL"}
            </Button>
            <Field
              label="Name"
              value={displayName}
              error={fieldErrors.name}
              onChange={(event) => {
                setDisplayName(event.target.value);
                clearFeedback(["name"]);
              }}
            />
            <Field
              label="Email"
              type="email"
              autoComplete="email"
              value={email}
              placeholder="name@example.com"
              error={fieldErrors.email}
              onChange={(event) => {
                setEmail(event.target.value);
                clearFeedback(["email"]);
              }}
            />
            <Field
              label="About"
              multiline
              className="min-h-20"
              value={about}
              error={fieldErrors.about}
              onChange={(event) => {
                setAbout(event.target.value);
                clearFeedback(["about"]);
              }}
            />
            <Button
              className="self-start"
              busy={busy === "profile"}
              disabled={busy !== ""}
              onClick={() => void saveIdentity()}
            >
              {busy === "profile" ? "Saving…" : "Save profile"}
            </Button>
            {DOCUMENTS.map((document) => {
              const draft = documents[document.kind] ?? { title: "", body: "" };
              const titleError = fieldErrors[`${document.kind}-title`];
              const bodyError = fieldErrors[`${document.kind}-body`];
              return (
                <section key={document.kind} className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">{document.label}</h3>
                  <Field
                    label={`${document.label} title`}
                    hideLabel
                    value={draft.title}
                    placeholder="Title"
                    error={titleError}
                    onChange={(event) => {
                      setDocuments((current) => ({
                        ...current,
                        [document.kind]: { ...draft, title: event.target.value },
                      }));
                      clearFeedback([`${document.kind}-title`]);
                    }}
                  />
                  <Field
                    label={`${document.label} text`}
                    hideLabel
                    multiline
                    className="min-h-24"
                    value={draft.body}
                    placeholder={`Paste your ${document.label.toLowerCase()} text`}
                    error={bodyError}
                    onChange={(event) => {
                      setDocuments((current) => ({
                        ...current,
                        [document.kind]: { ...draft, body: event.target.value },
                      }));
                      clearFeedback([`${document.kind}-body`]);
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    {document.kind === "cv" && (
                      <label className={busy !== "" ? `${button.secondary} opacity-40` : button.secondary}>
                        {busy === "cv-upload" ? "Reading CV…" : "Upload CV"}
                        <input
                          type="file"
                          accept=".pdf,.txt,.md,.docx,application/pdf"
                          className="hidden"
                          disabled={busy !== ""}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file) {
                              void uploadCv(file);
                            }
                          }}
                        />
                      </label>
                    )}
                    <Button
                      variant="secondary"
                      busy={busy === document.kind}
                      disabled={busy !== ""}
                      onClick={() => void saveDocument(document.kind, document.label)}
                    >
                      {busy === document.kind ? "Saving…" : `Save ${document.label}`}
                    </Button>
                    <Button
                      variant="quiet"
                      busy={busy === `${document.kind}-remove`}
                      disabled={busy !== ""}
                      onClick={() => void removeDocument(document.kind, document.label)}
                    >
                      {busy === `${document.kind}-remove` ? "Removing…" : "Remove"}
                    </Button>
                  </div>
                </section>
              );
            })}
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Saved ideas</h3>
              <p className={hint}>Ideas from your chats. Chats that use the profile can see a short list.</p>
              <Field
                label="Idea"
                hideLabel
                multiline
                className="min-h-16"
                value={idea}
                placeholder="Add an idea"
                error={fieldErrors.idea}
                onChange={(event) => {
                  setIdea(event.target.value);
                  clearFeedback(["idea"]);
                }}
              />
              <Button
                variant="secondary"
                className="self-start"
                busy={busy === "idea"}
                disabled={busy !== ""}
                onClick={() => void addIdea()}
              >
                {busy === "idea" ? "Saving…" : "Add idea"}
              </Button>
              <ul className="flex flex-col gap-2">
                {notes.map((note) => (
                  <li key={note.id} className="rounded-lg bg-neutral-50 px-3 py-2">
                    <p className="whitespace-pre-wrap text-sm">{note.body}</p>
                    <Button variant="quiet" className="mt-1" onClick={() => void removeNote(note.id)}>
                      Delete
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function FormStatus({ notice, error }: { notice: string; error: string }) {
  if (!notice && !error) {
    return null;
  }
  if (error) {
    return <Banner tone="danger">{error}</Banner>;
  }
  return <Banner tone="success">{notice}</Banner>;
}

function without(errors: FieldErrors, keys: string[]): FieldErrors {
  const next = { ...errors };
  for (const key of keys) {
    delete next[key];
  }
  return next;
}

function prefixErrors(kind: string, errors: FieldErrors): FieldErrors {
  const next: FieldErrors = {};
  if (errors.title) {
    next[`${kind}-title`] = errors.title;
  }
  if (errors.body) {
    next[`${kind}-body`] = errors.body;
  }
  return next;
}

function applyProfile(
  profile: {
    displayName: string;
    email: string;
    about: string;
    documents: { kind: string; title: string; body: string }[];
    notes: ProfileNote[];
  },
  setDisplayName: (value: string) => void,
  setEmail: (value: string) => void,
  setAbout: (value: string) => void,
  setDocuments: (value: Record<string, DocumentDraft>) => void,
  setNotes: (value: ProfileNote[]) => void,
) {
  setDisplayName(profile.displayName);
  setEmail(profile.email);
  setAbout(profile.about);
  const next: Record<string, DocumentDraft> = {};
  for (const document of profile.documents) {
    next[document.kind] = { title: document.title, body: document.body };
  }
  setDocuments(next);
  setNotes(profile.notes);
}
