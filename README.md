# QuizArena

QuizArena is a role-based online examination platform developed using Angular. The application provides separate functionality for administrators, teachers and students and communicates with a provided mock REST API.

## Technology Stack

- Angular 22
- TypeScript with strict type checking
- Angular Material
- Angular CDK
- SCSS and CSS custom properties
- RxJS and Angular Signals
- npm

## Technical Decisions

- Standalone Angular architecture
- Zoneless change detection
- Client-side rendering
- Lazy-loaded feature routes
- Light and dark theme support
- Server-side pagination, filtering and sorting where supported by the API
- Local Material and CDK imports
- No external state management library

## Application Architecture

QuizArena follows a hybrid architecture that combines feature-based organization with application-wide infrastructure and reusable functionality.

### Planned Directory Structure

```text
src/app/
├── core/
├── shared/
├── features/
│   ├── auth/
│   ├── admin/
│   ├── teacher/
│   ├── student/
│   ├── exam-shared/
│   └── errors/
├── app.ts
├── app.html
├── app.scss
├── app.config.ts
└── app.routes.ts
```

Directories and files are created incrementally as their functionality is implemented.

### Core

Contains application-wide infrastructure such as HTTP configuration, interceptors, session management, authorization guards, global loading, notifications and theme management.

### Shared

Contains reusable, business-independent components, directives, pipes, validators, utilities and common models.

Shared functionality must not depend on business features or application-specific core services.

### Features

Contains business functionality organized into independent feature areas.

- **Auth:** Login and authentication workflow.
- **Admin:** User and class management.
- **Teacher:** Question bank and examination management.
- **Student:** Examination participation and results.
- **Exam Shared:** Reusable exam-specific functionality shared across features.
- **Errors:** Access denied and page not found screens.

Feature-specific components, services, models and state remain within their respective feature directories.

## Architecture Principles

- Maintain separation between UI logic, API communication and complex feature state wherever justified.
- Keep related feature files together.
- Avoid circular dependencies between features.
- Keep shared functionality independent of business rules.
- Avoid unnecessary abstractions and generic CRUD base classes.
- Create reusable components only when meaningful reuse is identified.
- Use Angular Material directly for standard UI components.
- Build custom components for business-specific functionality.
- Create folders and files only when required.
- Maintain strict TypeScript and avoid explicit `any`.

## Getting Started

Install dependencies:

```bash
npm ci
```

Start the development server:

```bash
npm start
```

Open http://localhost:4200 in the browser.

Create a production build:

```bash
npm run build
```

## Project Status

The Angular application, UI library configuration and application architecture have been established. Business features will be implemented incrementally.

## TypeScript Models and API Contracts

QuizArena defines typed API contracts based on the supplied mock backend implementation.

- Interfaces represent plain API request and response objects.
- Type aliases represent literal unions, discriminated unions and type transformations.
- Runtime constants use `as const` when both runtime values and compile-time types are required.
- Common pagination and API error contracts are maintained in `shared/models/`.
- Authentication API contracts are maintained in `features/auth/models/`.
- Feature-specific models are created incrementally within their owning features.
- Request and response contracts remain separate.
- Optional and nullable properties reflect actual backend behavior.
- ISO date-time strings remain strings in API DTOs and are explicitly converted before calculations.
- Runtime validation is introduced at critical data boundaries.
- Explicit `any`, unnecessary model duplication and universal response wrappers are avoided.

The backend README and source implementation are the source of truth for API contracts.

## API Configuration and Development Connectivity

The application uses Angular HttpClient for REST API communication.

### Running the Backend

Inside the supplied `quizarena-api` directory:

```bash
npm install
npm run start:calm
```

The backend runs at `http://localhost:3001/api`.

### Running the Frontend

Inside the Angular project:

```bash
npm ci
npm start
```

The frontend runs at `http://localhost:4200`.

### Development Proxy

The Angular development proxy forwards `/api/**` requests to `http://localhost:3001`.

Backend connectivity can be verified using:

- Direct backend: `http://localhost:3001/api/health`
- Angular proxy: `http://localhost:4200/api/health`

### API Service Conventions

- API configuration is centralized through environment files and the `API_BASE_URL` injection token.
- Feature-specific API services use Angular HttpClient and strongly typed Observables.
- API services do not subscribe internally.
- Query parameters use typed models and HttpParams.
- Global HTTP behaviour is separated from feature-specific error handling.
- Automatic retries and response caching are introduced only when justified.
- Failed API requests must not be represented as successful empty responses.

### Production Configuration

The Angular development proxy is not available in production builds.

The production hosting server must forward `/api` requests to the deployed backend, or the production environment must specify the deployed API URL with appropriate CORS configuration.

Angular environment files must not contain secrets because their values are included in the client application bundle.