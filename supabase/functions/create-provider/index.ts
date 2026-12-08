
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const jsonResponse = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Missing Supabase environment configuration." }, 500);
  }

  const authorization = req.headers.get("Authorization");

  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Authentication required." }, 401);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    global: {
      headers: {
        Authorization: authorization,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: authData, error: authError } =
    await authClient.auth.getUser();

  if (authError || !authData.user) {
    return jsonResponse({
      error: "Unable to verify logged-in user.",
      details: authError?.message,
    }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("id, email, role")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (profileError) {
    return jsonResponse({
      error: "Unable to check administrator profile.",
      details: profileError.message,
      user_id: authData.user.id,
    }, 500);
  }

  if (!profile || profile.role !== "admin") {
    return jsonResponse({
      error: "Only administrators can create providers.",
      authenticated_user_id: authData.user.id,
      profile_found: !!profile,
      profile_role: profile?.role ?? null,
    }, 403);
  }

  let body;

  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const fullName = String(body.full_name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const phone = String(body.phone || "").trim();
  const specialization = String(body.specialization || "").trim();

  if (!fullName || !email || !password || !specialization) {
    return jsonResponse({
      error: "Full name, email, password, and specialization are required.",
    }, 400);
  }

  if (password.length < 8) {
    return jsonResponse({
      error: "Password must contain at least 8 characters.",
    }, 400);
  }

  const { data: createdUser, error: createError } =
    await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role: "provider",
      },
    });

  if (createError || !createdUser.user) {
    return jsonResponse({
      error: createError?.message || "Unable to create Auth account.",
    }, 400);
  }

  const userId = createdUser.user.id;

  const { error: profileInsertError } = await adminClient
    .from("profiles")
    .upsert({
      id: userId,
      full_name: fullName,
      email,
      phone: phone || null,
      role: "provider",
    }, { onConflict: "id" });

  if (profileInsertError) {
    await adminClient.auth.admin.deleteUser(userId);

    return jsonResponse({
      error: "Profile creation failed: " + profileInsertError.message,
    }, 500);
  }

  const { data: provider, error: providerError } = await adminClient
    .from("service_providers")
    .insert({
      user_id: userId,
      specialization,
      availability_status: "available",
    })
    .select()
    .single();

  if (providerError) {
    await adminClient.auth.admin.deleteUser(userId);

    return jsonResponse({
      error: "Provider record creation failed: " + providerError.message,
    }, 500);
  }

  return jsonResponse({
    success: true,
    message: "Provider account created successfully.",
    provider: {
      id: provider.id,
      user_id: userId,
      full_name: fullName,
      email,
      specialization,
      availability_status: provider.availability_status,
    },
  });
});
