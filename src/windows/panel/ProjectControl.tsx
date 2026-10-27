import { useEffect, useState } from "react";
import { errorMessage } from "../../lib/error-message";
import { getConversation } from "../../lib/tauri/conversations";
import {
  chooseProjectFolder,
  createProject,
  deleteProject,
  listProjects,
  previewProject,
  setConversationProject,
} from "../../lib/tauri/projects";
import type { Conversation } from "../../types/conversation";
import type { Project, ProjectPreview } from "../../types/project";
import { Button } from "../../ui/Button";
import { ConfirmInline } from "../../ui/ConfirmInline";
import { Field } from "../../ui/Field";
import { Listbox } from "../../ui/Listbox";
import { hint } from "./controls";

type ProjectControlProps = {
  conversation: Conversation;
  disabled: boolean;
  onChange: (conversation: Conversation) => void;
};

export function ProjectControl({ conversation, disabled, onChange }: ProjectControlProps) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [preview, setPreview] = useState<ProjectPreview | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void listProjects()
      .then((items) => {
        if (live) {
          setProjects(items);
        }
      })
      .catch(() => {
        if (live) {
          setError("Projects are unavailable.");
        }
      });
    return () => {
      live = false;
    };
  }, [conversation.projectId]);

  useEffect(() => {
    if (!conversation.projectId) {
      return;
    }
    let live = true;
    const projectId = conversation.projectId;
    void previewProject(projectId)
      .then((next) => {
        if (live) {
          setPreview(next);
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (live) {
          setPreview(null);
          setError(errorMessage(reason));
        }
      });
    return () => {
      live = false;
    };
  }, [conversation.projectId]);

  async function attach(projectId: string) {
    if (disabled || busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (projectId === "none") {
        setPreview(null);
      }
      const updated = await setConversationProject(
        conversation.id,
        projectId === "none" ? null : projectId,
      );
      onChange(updated);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function pickFolder() {
    setError("");
    try {
      const picked = await chooseProjectFolder();
      if (picked) {
        setFolder(picked);
      }
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function saveProject() {
    setBusy(true);
    setError("");
    try {
      const project = await createProject(name, folder);
      const updated = await setConversationProject(conversation.id, project.id);
      setCreating(false);
      setName("");
      setFolder("");
      onChange(updated);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function removeProject() {
    if (!conversation.projectId) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await deleteProject(conversation.projectId);
      const updated = await getConversation(conversation.id);
      setConfirming(false);
      setPreview(null);
      onChange(updated);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  const options = [
    { id: "none", label: "No project" },
    ...projects.map((project) => ({ id: project.id, label: project.name })),
  ];

  return (
    <div className="flex flex-col gap-2">
      <Listbox
        label="Project"
        value={conversation.projectId ?? "none"}
        options={options}
        onChange={(id) => void attach(id)}
      />
      {conversation.projectName && (
        <p className={hint}>
          This chat can send text from {conversation.projectName}. Detach it and later messages leave
          those files out.
        </p>
      )}
      {preview && (
        <div className="flex flex-col gap-1">
          <p className={hint}>
            {preview.files.length === 0
              ? "No text files included."
              : `Included: ${preview.files.join(", ")}`}
          </p>
          {preview.skipped > 0 && (
            <p className={hint}>{preview.skipped} files were left out.</p>
          )}
          {preview.limited && <p className={hint}>The scan stopped early.</p>}
        </div>
      )}
      {error && <p className="text-xs text-red-700">{error}</p>}
      {confirming && conversation.projectName ? (
        <ConfirmInline
          message={`Delete "${conversation.projectName}"? Chats will stop sending its files. The folder on disk stays.`}
          confirmLabel="Delete"
          danger
          busy={busy}
          onConfirm={() => void removeProject()}
          onCancel={() => setConfirming(false)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {conversation.projectId && (
            <Button variant="danger" disabled={disabled || busy} onClick={() => setConfirming(true)}>
              Delete project
            </Button>
          )}
          <Button
            variant="secondary"
            disabled={disabled || busy}
            onClick={() => {
              setCreating((current) => !current);
              setError("");
            }}
          >
            New project
          </Button>
        </div>
      )}
      {creating && (
        <div className="flex flex-col gap-2">
          <Field label="Project name" value={name} onChange={(event) => setName(event.target.value)} />
          <Button variant="secondary" disabled={disabled || busy} onClick={() => void pickFolder()}>
            Choose folder
          </Button>
          {folder && <p className={`${hint} break-all`}>{folder}</p>}
          <Button disabled={disabled || busy || name.trim() === "" || folder === ""} onClick={() => void saveProject()}>
            Create and attach
          </Button>
        </div>
      )}
    </div>
  );
}
