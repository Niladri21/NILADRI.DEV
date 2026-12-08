// Public collaborator, profile & project data access (Supabase RLS-backed, zero mock fallbacks)
import { getSupabaseClient } from './supabaseClient.js';

export function filterCollaborators(list, { search = '', role = '', project = '' } = {}) {
  const q = search.trim().toLowerCase();
  const r = role.trim().toLowerCase();
  const p = project.trim().toLowerCase();

  return (list || []).filter(c => {
    if (!c.is_published || c.is_archived) return false;
    const matchesSearch =
      !q ||
      c.full_name.toLowerCase().includes(q) ||
      c.professional_role.toLowerCase().includes(q) ||
      (c.bio || '').toLowerCase().includes(q) ||
      (c.testimonials || []).some(t => (t.review_text || '').toLowerCase().includes(q));
    const matchesRole = !r || c.professional_role.toLowerCase() === r;
    const matchesProject =
      !p ||
      (c.projects || []).some(pr => pr.slug.toLowerCase() === p || pr.name.toLowerCase() === p);
    return matchesSearch && matchesRole && matchesProject;
  });
}

function normalizeCollaborator(c) {
  return {
    ...c,
    projects: (c.collaborator_projects || [])
      .filter(cp => cp.projects)
      .map(cp => ({ ...cp.projects, role: cp.role })),
    testimonials: (c.testimonials || [])
      .filter(t => t.status === 'APPROVED' && t.consent_to_publish)
      .map(t => ({
        ...t,
        project_name: t.projects?.name || '',
      })),
  };
}

export async function fetchPublishedCollaborators() {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from('collaborators')
    .select(`
      id, slug, full_name, professional_role, bio, avatar_url,
      portfolio_url, github_url, linkedin_url, location, is_published, is_archived, created_at,
      collaborator_projects ( role, projects ( id, name, slug ) ),
      testimonials ( id, review_text, status, is_featured, consent_to_publish, published_at, projects ( name, slug ) )
    `)
    .eq('is_published', true)
    .eq('is_archived', false)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Failed to load published collaborators.');
  }

  return { data: (data || []).map(normalizeCollaborator) };
}

export async function fetchCollaboratorBySlug(slug) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!cleanSlug) return { data: null };

  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from('collaborators')
    .select(`
      id, slug, full_name, professional_role, bio, avatar_url,
      portfolio_url, github_url, linkedin_url, location, is_published, is_archived, created_at,
      collaborator_projects ( role, projects ( id, name, slug, description ) ),
      testimonials ( id, review_text, status, is_featured, consent_to_publish, published_at, projects ( name, slug ) )
    `)
    .eq('slug', cleanSlug)
    .eq('is_published', true)
    .eq('is_archived', false)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Failed to load collaborator profile.');
  }
  if (!data) return { data: null };

  return { data: normalizeCollaborator(data) };
}

export async function fetchPublishedProjects() {
  const supabase = await getSupabaseClient();
  const { data, error } = await supabase
    .from('projects')
    .select('id, name, slug, description')
    .eq('is_published', true)
    .order('name');

  if (error) {
    throw new Error(error.message || 'Failed to load collaboration projects.');
  }
  return data || [];
}
