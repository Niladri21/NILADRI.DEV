// Spotlight data service (Supabase RLS-backed, zero mock fallbacks)
import { getSupabaseClient } from './supabaseClient.js';

export async function fetchActiveSpotlight() {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from('spotlights')
    .select(`
      id, collaborator_id, title, description, starts_at, ends_at, is_active,
      collaborators (
        id, slug, full_name, professional_role, bio, avatar_url,
        portfolio_url, github_url, linkedin_url, is_published, is_archived,
        collaborator_projects ( role, projects ( id, name, slug ) ),
        testimonials ( id, review_text, status, consent_to_publish, projects ( name ) )
      )
    `)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Failed to load featured spotlight.');
  }
  if (!data || !data.collaborators) {
    return { data: null };
  }

  const c = data.collaborators;
  if (!c.is_published || c.is_archived) {
    return { data: null };
  }

  const now = Date.now();
  if (data.starts_at && new Date(data.starts_at).getTime() > now) {
    return { data: null };
  }
  if (data.ends_at && new Date(data.ends_at).getTime() < now) {
    return { data: null };
  }

  return {
    data: {
      ...data,
      collaborator: {
        ...c,
        projects: (c.collaborator_projects || [])
          .filter(cp => cp.projects)
          .map(cp => ({ ...cp.projects, role: cp.role })),
        testimonials: (c.testimonials || [])
          .filter(t => t.status === 'APPROVED' && t.consent_to_publish)
          .map(t => ({ ...t, project_name: t.projects?.name || '' })),
      },
    },
  };
}
