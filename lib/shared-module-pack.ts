import { gzipSync, gunzipSync } from "node:zlib"
import { unstable_cache } from "next/cache"
import { getModulePackRevision, getQuestionPage } from "@/lib/question-bank-server"

type PackPage = Awaited<ReturnType<typeof getQuestionPage>>

// Keep authentication and the current audience check outside this cache.
// Keying by the database revision makes edits visible without a cache purge.
const readPublishedPage = unstable_cache(
  async (moduleName: string, level: string | null, pageSize: number, offset: number, revision: string) => {
    const page = await getQuestionPage({ moduleName, academicLevel: level, pageSize, offset })
    if (page.questions.length && page.updatedAt !== new Date(revision).toISOString()) {
      throw new Error("The question bank changed while loading the module.")
    }
    return gzipSync(JSON.stringify(page)).toString("base64")
  },
  ["mednexus-offline-module-page-v1"],
  { revalidate: 7 * 24 * 60 * 60 },
)

export async function getSharedModulePackPage(moduleName: string, level: string | null, pageSize: number, offset: number): Promise<PackPage> {
  const revision = await getModulePackRevision(moduleName, level)
  if (revision && offset < 25_000) {
    try {
      const data = await readPublishedPage(moduleName, level, pageSize, offset, revision)
      return JSON.parse(gunzipSync(Buffer.from(data, "base64")).toString("utf8")) as PackPage
    } catch {
      // Keep downloads working if the platform cache is unavailable or an item is oversized.
    }
  }
  return getQuestionPage({ moduleName, academicLevel: level, pageSize, offset })
}
