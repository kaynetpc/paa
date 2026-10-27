import { invoke } from "@tauri-apps/api/core";
import type { Conversation } from "../../types/conversation";
import type { Project, ProjectPreview } from "../../types/project";

export function listProjects(): Promise<Project[]> {
  return invoke<Project[]>("project_list");
}

export function createProject(name: string, folder: string): Promise<Project> {
  return invoke<Project>("project_create", { name, folder });
}

export function deleteProject(id: string): Promise<void> {
  return invoke("project_delete", { id });
}

export function previewProject(id: string): Promise<ProjectPreview> {
  return invoke<ProjectPreview>("project_preview", { id });
}

export function chooseProjectFolder(): Promise<string | null> {
  return invoke<string | null>("project_choose_folder");
}

export function setConversationProject(
  id: string,
  projectId: string | null,
): Promise<Conversation> {
  return invoke<Conversation>("conversation_set_project", { id, projectId });
}
