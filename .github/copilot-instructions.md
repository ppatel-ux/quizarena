# QuizArena Angular and TypeScript Rules

This is the single source of truth for frontend coding conventions in this
project. Apply it to all new and modified code under `src/`. Update this file
when the team adopts a new convention instead of creating duplicate rules
documents. Product and task requirements take precedence when they explicitly
specify a different behavior; document that exception here when it is likely
to recur.

## TypeScript

- Keep TypeScript and Angular template strictness enabled.
- Prefer inferred types when the expression makes the type clear.
- Do not use `any`. Use `unknown` at uncertain boundaries and narrow it with
  runtime checks before use.
- Prefer precise models, discriminated unions, and type guards over unsafe
  casts. Explain any unavoidable cast at its use site.
- Preserve explicit error information; do not silently swallow failures or
  convert failed operations into successful empty results.

## Angular architecture

- Use standalone components, directives, and pipes. Standalone is the
  default; do not write `standalone: true`.
- Lazy-load feature route trees and feature components. Do not eagerly import
  lazy feature implementations from the application shell or core startup.
- Keep shared infrastructure and all application models in `core/` and
  `core/models/`. Keep dialog components and their templates/styles in
  `core/dialogs/`. Feature pages and API services remain in their role folders.
  Keep feature-specific dialogs lazy by importing them from the pages that use them.
- Use `@Service()` for new root singleton services on the project's Angular
  22+ version. Use `inject()` for dependencies. Keep services focused and
  avoid subscriptions inside API services.
- Use signals for synchronous UI and service state. Keep writable signals
  private, expose readonly signals, and use `computed()` for derived values.
  Use `linkedSignal()` only when derived writable state must stay synchronized.
- Do not use `mutate()` on signals. Use `set()` or `update()`.
- Do not specify `ChangeDetectionStrategy.OnPush`; it is the default in the
  project's Angular version.
- Do not use `@HostBinding` or `@HostListener`; declare host bindings in the
  directive or component `host` metadata.
- Use functional guards and interceptors for application-wide routing and
  HTTP behavior, following the existing centralized registrations.
- Avoid unnecessary effects, wrappers, abstractions, dependencies, and
  conversions between Signals and Observables.

## Components, forms, and templates

- Keep components small and focused. Use `input()`, `output()`, and `model()`
  for component APIs instead of the corresponding decorators.
- Keep small templates inline; use external template and style paths relative
  to the component TypeScript file when they improve clarity.
- Prefer Signal Forms for new forms on the project's Angular version. When
  Signal Forms are unsuitable, use typed Reactive Forms. Do not introduce
  template-driven forms.
- Import only the Angular directives, pipes, and Material modules a component
  uses. Do not import `CommonModule` just for template conveniences.
- Use native control flow (`@if`, `@for`, `@switch`) rather than
  `*ngIf`, `*ngFor`, or `*ngSwitch`.
- Use `class` and `style` bindings; do not use `ngClass` or `ngStyle`.
- Use `AsyncPipe` for template subscriptions where appropriate. Do not assume
  browser globals such as `window`, `document`, or `new Date()` are available
  in templates.
- Use `NgOptimizedImage` for static image assets. Inline data images are the
  exception.

## Accessibility and responsive UI

- Meet WCAG 2.2 AA for changed UI and resolve all applicable axe findings.
- Prefer semantic HTML and native controls. Provide accessible names, correct
  roles/states, keyboard operation, visible focus, and logical focus handling.
- Maintain readable contrast in both themes. Do not communicate meaning using
  colour alone; keep status and error feedback perceivable by assistive
  technology.
- Check responsive layouts at relevant narrow, tablet, and desktop widths;
  prevent unintended horizontal scrolling.
- Include automated accessibility checks when available and manually verify
  keyboard and screen-reader-relevant behavior for interactive changes.

## State and browser storage

- Keep state transformations pure and predictable. Use RxJS for asynchronous
  streams, cancellation, and request composition; do not add blanket retries.
- Before adding persistent browser storage, evaluate IndexedDB for the use
  case, especially for structured, larger, offline, or recoverable feature
  data. Record why the selected storage is appropriate.
- Use localStorage only when its small, synchronous key/value behavior is
  suitable or when a product contract explicitly requires it. Validate stored
  values and handle unavailable/blocked storage without breaking the app.
- Never store secrets in client-side storage. Treat the existing authentication
  token persistence as a documented security limitation.

## Verification before completion

- Run `npm run build` after Angular or styling changes.
- Run focused tests for changed behavior when a test runner is configured.
  Add tests for meaningful new behavior and edge cases, not implementation
  details.
- For UI changes, verify the relevant route and interaction states, responsive
  behavior, keyboard access, theme behavior, and axe results where tooling is
  available.
- Report checks actually run and any remaining gaps. A successful build alone
  is not proof of runtime or accessibility correctness.

## Current project baseline

- Angular 22 and strict TypeScript/template checks are configured.
- The application uses lazy feature routes, signal-based state, Angular
  Material, and typed Reactive Forms for the existing login form.
- The current source has no static `<img>` assets, `any` types, `CommonModule`,
  `ngClass`/`ngStyle`, structural `*ng...` control flow, explicit OnPush
  strategy, or HostBinding/HostListener decorators.
- `package.json` currently has no test or axe script. Do not report those
  checks as passing unless tooling is added and the checks are run.
