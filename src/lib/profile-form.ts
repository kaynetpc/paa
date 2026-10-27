const NAME_LIMIT = 80;
const EMAIL_LIMIT = 120;
const ABOUT_LIMIT = 2_000;
const TITLE_LIMIT = 120;
const BODY_LIMIT = 8_000;
const IDEA_LIMIT = 500;

export type FieldErrors = Record<string, string>;

export function validateIdentity(name: string, email: string, about: string): FieldErrors {
  const errors: FieldErrors = {};
  const nameError = limited(name, NAME_LIMIT, false);
  if (nameError) {
    errors.name = nameError;
  }
  const emailError = emailProblem(email);
  if (emailError) {
    errors.email = emailError;
  }
  const aboutError = limited(about, ABOUT_LIMIT, false);
  if (aboutError) {
    errors.about = aboutError;
  }
  return errors;
}

export function validateDocument(title: string, body: string): FieldErrors {
  const errors: FieldErrors = {};
  const titleError = limited(title, TITLE_LIMIT, false);
  if (titleError) {
    errors.title = titleError;
  }
  const bodyError = limited(body, BODY_LIMIT, true);
  if (bodyError) {
    errors.body = bodyError === "Add some text before saving." ? "Add the document text before saving." : bodyError;
  }
  return errors;
}

export function validateIdea(idea: string): string {
  return limited(idea, IDEA_LIMIT, true);
}

export function validateProfileUrl(url: string): string {
  const text = url.trim();
  if (!text) {
    return "Paste a profile URL first.";
  }
  if (hasBadControl(text)) {
    return "Remove unusual characters from the URL.";
  }
  if (!text.startsWith("http://") && !text.startsWith("https://")) {
    return "Use a public http or https URL.";
  }
  return "";
}

function emailProblem(email: string): string {
  if (hasBadControl(email)) {
    return "Remove unusual characters from the email.";
  }
  const text = email.trim();
  if (!text) {
    return "";
  }
  if ([...text].length > EMAIL_LIMIT) {
    return `Use ${EMAIL_LIMIT.toLocaleString()} characters or fewer.`;
  }
  const at = text.indexOf("@");
  if (at <= 0 || at !== text.lastIndexOf("@") || at === text.length - 1 || text.includes(" ")) {
    return "Enter an email like name@example.com, or leave it empty.";
  }
  return "";
}

function limited(value: string, limit: number, required: boolean): string {
  if (hasBadControl(value)) {
    return "Remove unusual characters.";
  }
  const text = value.trim();
  if (!text && required) {
    return "Add some text before saving.";
  }
  if ([...text].length > limit) {
    return `Use ${limit.toLocaleString()} characters or fewer.`;
  }
  return "";
}

function hasBadControl(value: string): boolean {
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code < 32 && ch !== "\n" && ch !== "\t") || code === 127) {
      return true;
    }
  }
  return false;
}
