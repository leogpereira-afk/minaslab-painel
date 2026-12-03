// O servidor devolve no máximo 1.000 linhas por consulta; listas maiores precisam vir em partes.
// Uso: fetchAllRows((from, to) => supabase.from('x').select('...').order('id').range(from, to))
// A consulta precisa ter uma ordem estável (ex.: terminar em .order('id')) para as partes não se repetirem.
export const FETCH_PAGE = 1000

type PageResult = { data: unknown[] | null; error: { message: string } | null }

export async function fetchAllRows<T = unknown>(
  makeQuery: (from: number, to: number) => PromiseLike<PageResult>,
  max = 50_000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = []
  for (let from = 0; from < max; from += FETCH_PAGE) {
    const result = await makeQuery(from, Math.min(from + FETCH_PAGE, max) - 1)
    if (result.error) return { data: rows, error: result.error }
    const batch = (result.data ?? []) as T[]
    rows.push(...batch)
    if (batch.length < FETCH_PAGE) break
  }
  return { data: rows, error: null }
}
