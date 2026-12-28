import type { SupabaseClient } from "@supabase/supabase-js";
import type { RemoteRow, SyncTransport } from "./syncRun";

const TABLE = "progress_sync";
const UNIQUE_VIOLATION = "23505";

/**
 * Talks to public.progress_sync (supabase/sync.sql) as the signed-in account.
 * Row-level security limits every call to that account's own row, so the
 * user id here only picks the row; it is not what keeps others out.
 * Errors are thrown, and runSync turns them into a friendly message.
 */
export function createSupabaseTransport(client: SupabaseClient, userId: string): SyncTransport {
  return {
    async read(): Promise<RemoteRow | null> {
      const { data, error } = await client.from(TABLE).select("data, updated_at").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return data ? { data: data.data, updatedAt: data.updated_at as string } : null;
    },

    async create(doc) {
      const { data, error } = await client.from(TABLE).insert({ user_id: userId, data: doc }).select("updated_at").single();
      if (error) {
        if (error.code === UNIQUE_VIOLATION) return "conflict";
        throw error;
      }
      return { updatedAt: data.updated_at as string };
    },

    async update(doc, expected) {
      const { data, error } = await client
        .from(TABLE)
        .update({ data: doc })
        .eq("user_id", userId)
        .eq("updated_at", expected)
        .select("updated_at");
      if (error) throw error;
      // No row matched: another device changed it since we read.
      if (!data || data.length === 0) return "conflict";
      return { updatedAt: data[0].updated_at as string };
    },
  };
}
