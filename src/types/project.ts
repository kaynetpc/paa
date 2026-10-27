export type Project = {
  id: string;
  name: string;
  folder: string;
  createdAt: string;
  updatedAt: string;
};

export type ProjectPreview = {
  files: string[];
  skipped: number;
  limited: boolean;
};
