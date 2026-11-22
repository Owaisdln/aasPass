import { useEffect, useState } from "react";
import { showToast } from "../src/native/toast";
import {
  getConnection,
  resetConnection,
  saveConnection,
  type Connection,
} from "../src/features/vendor/api/config";
import { ActionButton, Field, Screen, Section, TopBar } from "../src/native/ui";

export default function ConnectionScreen() {
  const [form, setForm] = useState<Connection>({
    apiUrl: "",
    supabaseUrl: "",
    supabaseAnonKey: "",
  });
  const [busy, setBusy] = useState(false);
  useEffect(() => setForm(getConnection()), []);

  const save = async () => {
    setBusy(true);
    try {
      setForm(await saveConnection(form));
      showToast("Connection settings have been saved.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Please try again.", {
        tone: "error",
        title: "Could not save settings",
      });
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      setForm(await resetConnection());
      showToast("Connection settings returned to app defaults.");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Please try again.", {
        tone: "error",
        title: "Could not reset settings",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <TopBar title="Connection" back backFallback="/" />
      <Section>
        <Field
          label="Server address"
          placeholder="http://localhost:3000"
          autoCapitalize="none"
          keyboardType="url"
          value={form.apiUrl}
          onChangeText={(apiUrl) => setForm({ ...form, apiUrl })}
        />
      </Section>
      <Section title="Email sign-in">
        <Field
          label="Supabase project address"
          placeholder="https://xyz.supabase.co"
          autoCapitalize="none"
          keyboardType="url"
          value={form.supabaseUrl}
          onChangeText={(supabaseUrl) => setForm({ ...form, supabaseUrl })}
        />
        <Field
          label="Public sign-in key"
          autoCapitalize="none"
          value={form.supabaseAnonKey}
          onChangeText={(supabaseAnonKey) => setForm({ ...form, supabaseAnonKey })}
        />
      </Section>
      <Section>
        <ActionButton
          title={busy ? "Saving…" : "Save settings"}
          disabled={busy}
          onPress={() => void save()}
        />
        <ActionButton
          title="Reset to defaults"
          secondary
          disabled={busy}
          onPress={() => void reset()}
        />
      </Section>
    </Screen>
  );
}
