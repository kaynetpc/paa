import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/error-message";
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
import { IconBack } from "../icons";
import { button, field, hint } from "./controls";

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

  async function extractUrl() {
    setError("");
    setNotice("");
    try {
      const extracted = await extractProfileUrl(profileUrl);
      if (extracted.email && email.trim() === "") {
        setEmail(extracted.email);
      }
      if (extracted.text) {
        setAbout(extracted.text);
      }
      setNotice("Review the extracted page, then save the profile.");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function uploadCv(file: File) {
    setError("");
    setNotice("");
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
      setNotice("Review the extracted CV, then save it.");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function saveIdentity() {
    setError("");
    setNotice("");
    try {
      const profile = await saveProfile(displayName, email, about);
      applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
      setNotice("Profile saved. New chats use it unless you turn that off.");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function saveDocument(kind: string) {
    const draft = documents[kind] ?? { title: "", body: "" };
    setError("");
    setNotice("");
    try {
      const profile = await setProfileDocument(kind, draft.title, draft.body);
      applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
      setNotice("Document saved on this machine.");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function removeDocument(kind: string) {
    setError("");
    setNotice("");
    try {
      const profile = await clearProfileDocument(kind);
      applyProfile(profile, setDisplayName, setEmail, setAbout, setDocuments, setNotes);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function addIdea() {
    setError("");
    setNotice("");
    try {
      const note = await addProfileNote(idea);
      setNotes((current) => [note, ...current]);
      setIdea("");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function removeNote(id: string) {
    setError("");
    try {
      await deleteProfileNote(id);
      setNotes((current) => current.filter((note) => note.id !== id));
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
        <button type="button" className={button.quiet} aria-label="Back" title="Back" onClick={onBack}>
          <IconBack />
        </button>
        <h2 className="text-sm font-medium">PAA profile</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
        {status === "loading" && <p className="text-sm text-neutral-500">Loading profile…</p>}
        {status === "error" && <p className="text-sm text-neutral-500">The profile is unavailable.</p>}
        {status === "ready" && (
          <div className="flex flex-col gap-4">
            <p className={hint}>
              This stays on this machine. A new chat includes a short excerpt unless you turn the
              profile off for that chat. In a chat, say “update my PAA profile” and confirm the
              change before it is saved.
            </p>
            <label className="flex flex-col gap-1 text-sm">
              Profile URL
              <input
                className={field}
                value={profileUrl}
                placeholder="https://"
                onChange={(event) => setProfileUrl(event.target.value)}
              />
            </label>
            <button
              type="button"
              className={button.secondary}
              disabled={profileUrl.trim() === ""}
              onClick={() => void extractUrl()}
            >
              Extract from URL
            </button>
            <label className="flex flex-col gap-1 text-sm">
              Name
              <input
                className={field}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Email
              <input
                className={field}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              About
              <textarea
                className={`${field} min-h-20`}
                value={about}
                onChange={(event) => setAbout(event.target.value)}
              />
            </label>
            <button type="button" className={button.primary} onClick={() => void saveIdentity()}>
              Save profile
            </button>
            {DOCUMENTS.map((document) => {
              const draft = documents[document.kind] ?? { title: "", body: "" };
              return (
                <section key={document.kind} className="flex flex-col gap-2">
                  <h3 className="text-sm font-medium">{document.label}</h3>
                  <input
                    className={field}
                    value={draft.title}
                    placeholder="Title"
                    onChange={(event) =>
                      setDocuments((current) => ({
                        ...current,
                        [document.kind]: { ...draft, title: event.target.value },
                      }))
                    }
                  />
                  <textarea
                    className={`${field} min-h-24`}
                    value={draft.body}
                    placeholder={`Paste your ${document.label.toLowerCase()} text`}
                    onChange={(event) =>
                      setDocuments((current) => ({
                        ...current,
                        [document.kind]: { ...draft, body: event.target.value },
                      }))
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    {document.kind === "cv" && (
                      <label className={button.secondary}>
                        Upload CV
                        <input
                          type="file"
                          accept=".pdf,.txt,.md,.docx,application/pdf"
                          className="hidden"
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
                    <button
                      type="button"
                      className={button.secondary}
                      onClick={() => void saveDocument(document.kind)}
                    >
                      Save {document.label}
                    </button>
                    <button
                      type="button"
                      className={button.quiet}
                      onClick={() => void removeDocument(document.kind)}
                    >
                      Remove
                    </button>
                  </div>
                </section>
              );
            })}
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Saved ideas</h3>
              <p className={hint}>Ideas from your chats. Chats that use the profile can see a short list.</p>
              <textarea
                className={`${field} min-h-16`}
                value={idea}
                placeholder="Add an idea"
                onChange={(event) => setIdea(event.target.value)}
              />
              <button
                type="button"
                className={button.secondary}
                disabled={idea.trim() === ""}
                onClick={() => void addIdea()}
              >
                Add idea
              </button>
              <ul className="flex flex-col gap-2">
                {notes.map((note) => (
                  <li key={note.id} className="rounded-lg bg-neutral-50 px-3 py-2">
                    <p className="whitespace-pre-wrap text-sm">{note.body}</p>
                    <button
                      type="button"
                      className={`${button.quiet} mt-1`}
                      onClick={() => void removeNote(note.id)}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            {notice && <p className="text-sm text-neutral-600">{notice}</p>}
            {error && <p className="text-sm text-red-700">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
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
