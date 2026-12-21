export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
export const introuvable = (quoi: string) => new HttpError(404, `${quoi} introuvable`);
