"use client";

/**
 * Supabase's OAuth server sends the user here to approve a connector.
 * One responsive page serves desktop and mobile.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AppLogo } from "@/components/app-logo";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/api-error";
import { isAllowedOAuthRedirect, rememberConsentReturn } from "@/lib/oauth-consent";
import { getSupabaseClient } from "@/lib/supabase";

type State =
  | { step: "loading" }
  | { step: "error"; message: string }
  | { step: "consent"; authorizationId: string; clientName: string; email: string };

export default function OAuthConsentPage(): React.JSX.Element {
  const router = useRouter();
  const [state, setState] = useState<State>({ step: "loading" });

  useEffect(() => {
    void (async () => {
      const fail = (message: string) => setState({ step: "error", message });
      const authorizationId = new URL(window.location.href).searchParams.get(
        "authorization_id",
      );
      const supabase = getSupabaseClient();
      if (!authorizationId || !supabase) {
        fail("This link is incomplete. Start connecting again from Claude.");
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        rememberConsentReturn(window.location.pathname + window.location.search);
        router.replace("/login");
        return;
      }
      const { data, error } =
        await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
      if (error || !data) {
        fail("This request has expired. Start connecting again from Claude.");
        return;
      }
      // Already approved earlier: Supabase hands back the redirect directly.
      if (!("authorization_id" in data)) {
        window.location.assign(data.redirect_url);
        return;
      }
      if (!isAllowedOAuthRedirect(data.redirect_uri)) {
        fail("itinly only connects to Claude, and this request came from another app.");
        return;
      }
      setState({
        step: "consent",
        authorizationId,
        clientName: data.client.name || "Claude",
        email: data.user.email,
      });
    })().catch((err) => setState({ step: "error", message: describeError(err) }));
  }, [router]);

  async function decide(authorizationId: string, approve: boolean) {
    const oauth = getSupabaseClient()!.auth.oauth;
    try {
      // On success the SDK redirects back to Claude.
      const { error } = approve
        ? await oauth.approveAuthorization(authorizationId)
        : await oauth.denyAuthorization(authorizationId);
      if (error) throw error;
    } catch (err) {
      toast.error(approve ? "Couldn't allow access" : "Couldn't cancel", {
        description: describeError(err),
      });
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-5 rounded-lg border border-border bg-card p-6 text-center">
        <AppLogo className="mx-auto h-12 w-12" />
        {state.step === "loading" && (
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
        )}
        {state.step === "error" && (
          <div className="flex items-start gap-3 text-left text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <span>{state.message}</span>
          </div>
        )}
        {state.step === "consent" && (
          <>
            <h1 className="text-lg font-semibold">
              Let {state.clientName} read your trips?
            </h1>
            <p className="text-sm text-muted-foreground">
              It can see your itineraries, confirmation codes, to-dos and costs,
              including trips shared with you. It can&apos;t change them.
            </p>
            <p className="text-sm text-muted-foreground">
              Signed in as <span className="text-foreground">{state.email}</span>
            </p>
            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => void decide(state.authorizationId, false)}
              >
                Cancel
              </Button>
              <Button
                className="flex-1"
                onClick={() => void decide(state.authorizationId, true)}
              >
                Allow
              </Button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
