export type ProfileDocument = {
  kind: string;
  title: string;
  body: string;
  updatedAt: string;
};

export type ProfileNote = {
  id: string;
  body: string;
  createdAt: string;
};

export type Profile = {
  displayName: string;
  email: string;
  about: string;
  updatedAt: string;
  documents: ProfileDocument[];
  notes: ProfileNote[];
};
