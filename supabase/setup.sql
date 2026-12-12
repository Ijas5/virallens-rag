-- Run once in a new Supabase project.
begin;

-- Enable vector search
create extension if not exists vector with schema extensions;

-- 1. Main documents table
create table public.documents (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    title text not null,
    active_version integer not null default 0,
    created_at timestamptz default now(),
    updated_at timestamptz default now(),
    unique (id, user_id)
);

-- 2. Document versions
create table public.document_versions (
    id uuid primary key default gen_random_uuid(),
    document_id uuid not null,
    user_id uuid not null references auth.users(id) on delete cascade,
    version_number integer not null,
    storage_path text not null,
    status text not null default 'processing'
        check (status in ('processing', 'active', 'failed', 'superseded')),
    checksum text,
    created_at timestamptz default now(),

    unique (document_id, version_number),
    unique (id, document_id, user_id),

    foreign key (document_id, user_id)
        references public.documents(id, user_id)
        on delete cascade
);

-- 3. Document chunks and embeddings
create table public.document_chunks (
    id uuid primary key default gen_random_uuid(),
    document_id uuid not null,
    version_id uuid not null,
    user_id uuid not null references auth.users(id) on delete cascade,
    chunk_index integer not null,
    content text not null,
    page_number integer,
    embedding extensions.vector(1536),
    created_at timestamptz default now(),

    unique (version_id, chunk_index),

    foreign key (version_id, document_id, user_id)
        references public.document_versions(id, document_id, user_id)
        on delete cascade
);

-- Indexes
create index documents_user_idx
on public.documents(user_id);

create index versions_document_idx
on public.document_versions(document_id, version_number);

create index chunks_user_idx
on public.document_chunks(user_id);

create index chunks_version_idx
on public.document_chunks(version_id);

-- Vector similarity index
create index chunks_embedding_idx
on public.document_chunks
using hnsw (embedding extensions.vector_cosine_ops);

-- Enable Row Level Security
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_chunks enable row level security;

-- Document policies
create policy "Users manage their own documents"
on public.documents
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Version policies
create policy "Users manage their own versions"
on public.document_versions
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Chunk policies
create policy "Users manage their own chunks"
on public.document_chunks
for all
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Private file storage bucket
insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;

-- Storage read policy
create policy "Users read their own files"
on storage.objects
for select
to authenticated
using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
);

-- Storage upload policy
create policy "Users upload their own files"
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
);

-- Storage delete policy
create policy "Users delete their own files"
on storage.objects
for delete
to authenticated
using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
);

-- Storage update policy
create policy "Users update their own files"
on storage.objects
for update
to authenticated
using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
);

grant select, insert, update, delete on public.documents, public.document_versions,
    public.document_chunks to authenticated;
revoke all on public.documents, public.document_versions, public.document_chunks from anon;

create or replace function public.match_document_chunks(
    query_embedding extensions.vector(1536),
    match_count integer default 5
)
returns table (
    chunk_id uuid,
    document_id uuid,
    version_id uuid,
    content text,
    page_number integer,
    similarity double precision
)
language sql
stable
security invoker
set search_path = pg_catalog, extensions
as $$
    select
        c.id,
        c.document_id,
        c.version_id,
        c.content,
        c.page_number,
        1 - (c.embedding <=> query_embedding) as similarity
    from public.document_chunks c
    join public.documents d
        on d.id = c.document_id
       and d.user_id = c.user_id
    join public.document_versions v
        on v.id = c.version_id
       and v.document_id = c.document_id
       and v.user_id = c.user_id
    where
        c.user_id = auth.uid()
        and v.version_number = d.active_version
        and v.status = 'active'
        and c.embedding is not null
    order by c.embedding <=> query_embedding
    limit least(greatest(match_count, 1), 20);
$$;

revoke execute on function public.match_document_chunks(extensions.vector, integer) from public, anon;
grant execute on function public.match_document_chunks(
    extensions.vector, integer
) to authenticated;

commit;
