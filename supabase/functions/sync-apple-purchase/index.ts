import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type PlanType = 'free' | 'store' | 'org_light' | 'org_standard' | 'org_premium' | 'organization';

type RevenueCatEntitlement = {
  expires_date?: string | null;
  product_identifier?: string | null;
  purchase_date?: string | null;
};

type RevenueCatSubscriber = {
  entitlements?: Record<string, RevenueCatEntitlement>;
  management_url?: string | null;
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const REVENUECAT_SECRET_API_KEY = Deno.env.get('REVENUECAT_SECRET_API_KEY')!;

const STORE_ENTITLEMENT_ID = Deno.env.get('REVENUECAT_ENTITLEMENT_STORE') || 'store';
const ORG_STANDARD_ENTITLEMENT_ID = Deno.env.get('REVENUECAT_ENTITLEMENT_ORG_STANDARD') || 'org_standard';
const ORG_PREMIUM_ENTITLEMENT_ID = Deno.env.get('REVENUECAT_ENTITLEMENT_ORG_PREMIUM') || 'org_premium';
const LOGIN_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const addDays = (base: Date, days: number): Date => {
  const next = new Date(base);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
};

const generateLoginCode = (): string => {
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code += LOGIN_CODE_CHARS[Math.floor(Math.random() * LOGIN_CODE_CHARS.length)];
  }
  return code;
};

const isOrganizationPlan = (plan: PlanType | null): boolean =>
  plan === 'org_light' || plan === 'org_standard' || plan === 'org_premium' || plan === 'organization';

const isEntitlementActive = (entitlement: RevenueCatEntitlement | undefined): boolean => {
  if (!entitlement) return false;
  if (!entitlement.expires_date) return true;
  return new Date(entitlement.expires_date).getTime() > Date.now();
};

const resolvePlanFromEntitlements = (
  entitlements: Record<string, RevenueCatEntitlement> | undefined,
): { plan: PlanType | null; purchaseDate: string | null } => {
  if (!entitlements) return { plan: null, purchaseDate: null };

  if (isEntitlementActive(entitlements[ORG_PREMIUM_ENTITLEMENT_ID])) {
    return {
      plan: 'org_premium',
      purchaseDate: entitlements[ORG_PREMIUM_ENTITLEMENT_ID]?.purchase_date ?? null,
    };
  }

  if (isEntitlementActive(entitlements[ORG_STANDARD_ENTITLEMENT_ID])) {
    return {
      plan: 'org_standard',
      purchaseDate: entitlements[ORG_STANDARD_ENTITLEMENT_ID]?.purchase_date ?? null,
    };
  }

  if (isEntitlementActive(entitlements[STORE_ENTITLEMENT_ID])) {
    return {
      plan: 'store',
      purchaseDate: entitlements[STORE_ENTITLEMENT_ID]?.purchase_date ?? null,
    };
  }

  return { plan: null, purchaseDate: null };
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!accessToken) {
      return new Response(JSON.stringify({ error: 'Missing access token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(accessToken);
    if (authError || !user) {
      return new Response(JSON.stringify({
        error: 'Unauthorized',
        detail: authError?.message ?? 'No user found',
      }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rcResponse = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(user.id)}`,
      {
        headers: {
          Authorization: `Bearer ${REVENUECAT_SECRET_API_KEY}`,
          'X-Platform': 'ios',
        },
      },
    );

    if (!rcResponse.ok) {
      const details = await rcResponse.text();
      return new Response(JSON.stringify({
        error: 'Failed to fetch RevenueCat customer',
        detail: details,
      }), {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const rcPayload = await rcResponse.json() as { subscriber?: RevenueCatSubscriber };
    const subscriber = rcPayload.subscriber;
    const { plan, purchaseDate } = resolvePlanFromEntitlements(subscriber?.entitlements);

    if (!plan) {
      return new Response(JSON.stringify({
        error: 'No active Apple purchase found for this account',
      }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let organizationId: string | null = null;
    if (isOrganizationPlan(plan)) {
      const { data: existingOrg, error: orgSelectError } = await supabaseAdmin
        .from('organizations')
        .select('id')
        .eq('owner_id', user.id)
        .limit(1)
        .maybeSingle();
      if (orgSelectError) throw orgSelectError;

      if (existingOrg?.id) {
        organizationId = existingOrg.id;
      } else {
        const { data: createdOrg, error: createOrgError } = await supabaseAdmin
          .from('organizations')
          .insert({
            name: '団体1',
            owner_id: user.id,
          })
          .select('id')
          .single();
        if (createOrgError) throw createOrgError;

        organizationId = createdOrg.id;
        const { error: memberError } = await supabaseAdmin
          .from('organization_members')
          .upsert(
            {
              organization_id: createdOrg.id,
              user_id: user.id,
              role: 'owner',
            },
            { onConflict: 'organization_id,user_id' },
          );
        if (memberError) throw memberError;
      }
    }

    const currentPeriodStartIso = purchaseDate ?? new Date().toISOString();
    const currentPeriodEndIso = addDays(new Date(currentPeriodStartIso), 3650).toISOString();

    const { error: subscriptionUpdateError } = await supabaseAdmin
      .from('subscriptions')
      .update({
        plan_type: plan,
        organization_id: organizationId,
        status: 'active',
        cancel_at_period_end: false,
        current_period_start: currentPeriodStartIso,
        current_period_end: currentPeriodEndIso,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id);
    if (subscriptionUpdateError) throw subscriptionUpdateError;

    const { data: existingBranches, error: branchSelectError } = await supabaseAdmin
      .from('branches')
      .select('id')
      .eq('owner_id', user.id)
      .limit(1);
    if (branchSelectError) throw branchSelectError;

    if (!existingBranches || existingBranches.length === 0) {
      const branchId = crypto.randomUUID();
      const { error: branchInsertError } = await supabaseAdmin.from('branches').insert({
        id: branchId,
        branch_code: 'S001',
        branch_name: '店舗1',
        password: '0000',
        sales_target: 0,
        status: 'active',
        owner_id: user.id,
        organization_id: organizationId,
        created_at: new Date().toISOString(),
      });
      if (branchInsertError) throw branchInsertError;

      const { data: subData, error: subSelectError } = await supabaseAdmin
        .from('subscriptions')
        .select('id')
        .eq('user_id', user.id)
        .single();
      if (subSelectError) throw subSelectError;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const loginCode = generateLoginCode();
        const { error: loginCodeError } = await supabaseAdmin.from('login_codes').insert({
          code: loginCode,
          branch_id: branchId,
          subscription_id: subData.id,
          created_by: user.id,
          is_active: true,
          created_at: new Date().toISOString(),
        });
        if (!loginCodeError) break;
        if (loginCodeError.code !== '23505') throw loginCodeError;
      }
    } else if (organizationId) {
      const { error: branchUpdateError } = await supabaseAdmin
        .from('branches')
        .update({ organization_id: organizationId })
        .eq('owner_id', user.id)
        .is('organization_id', null);
      if (branchUpdateError) throw branchUpdateError;
    }

    return new Response(JSON.stringify({
      success: true,
      plan,
      managementUrl: subscriber?.management_url ?? null,
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
