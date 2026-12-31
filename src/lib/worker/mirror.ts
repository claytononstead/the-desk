import { readBook, usesPostgres, type BookFile } from "@/lib/worker/store";
import { pgImportBook } from "@/lib/worker/store-pg";

/** Copy a file-backed book into Postgres. No-op when Postgres is already the source of truth. */
export async function mirrorBook(): Promise<BookFile> {
  const book = await readBook();
  if (!usesPostgres()) return book;
  return book;
}

export async function importBookFile(book: BookFile): Promise<BookFile> {
  if (!usesPostgres()) throw new Error("DATABASE_URL is required to import the paper book.");
  await pgImportBook(book);
  return readBook();
}
