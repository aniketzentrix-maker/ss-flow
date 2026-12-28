# Shared ERP views

Import from `@/components/erp` in a module's client wrapper. Keep session checks,
plant scoping, validation and queries on the server. Pass serializable records
and capabilities across the client boundary. Define render callbacks inside
the client wrapper.

## Lists

Supply a pathname without a query string, the current query and only the
authorized page of rows. Pass a stable unique string from `getRowKey`.
Use the URL query as the source of truth for browser history and refreshes.

- Enable search only for pages that understand `q`. Set `search={false}` elsewhere.
- Each field ID is a GET parameter. Use the endpoint's existing date keys and
  allowed select values. A GET form submits empty controls as empty strings.
- Only provide `sortKey` if the server supports `sort` and `dir=asc|desc`.
  Allowlist sortable fields on the server.
- Supply pagination for 1-based `page` routes. Supply `sizes` only if the
  route accepts `pageSize`. Preserve the requested page size in the query.
- Grouping and bulk selection are limited to the current page. Recheck every
  selected record in the server action. A cell can render a link for navigation.

## Boards

Omit transition for read-only boards. Use stable stage IDs. Native drag and
drop and the keyboard/touch select use the same transition handler.
The synchronous canMove predicate reads the caller's authorized capabilities.
Validate checks transition prerequisites. Mutate must call the module's existing
authorized mutation, interpret HTTP and domain failures, and revalidate or
refetch rows after success. Return `{ ok: false, message }` for rejected changes.
The board never edits row state locally. After an ambiguous network failure,
refresh before retrying. Provide only actions allowed for each record.

## Forms

Wrap FormView in the module's form to retain submission and validation.
Tabs stay mounted to preserve input state. Native fieldsets disable normal
controls in read-only mode. Supply read-only variants of custom widgets,
links, activity actions and portal controls separately. Smart buttons can
still open related records. Render ActivityTimeline with authorized history.
