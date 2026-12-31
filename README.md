# Suivi Visiteurs

[![CI](https://github.com/aymenebk/visiteurs-residence/actions/workflows/ci.yml/badge.svg)](https://github.com/aymenebk/visiteurs-residence/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js_24-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Expo](https://img.shields.io/badge/Expo-000020?style=flat-square&logo=expo&logoColor=white)

Système de gestion des visiteurs et des véhicules d'une résidence : les gardiens enregistrent les entrées et sorties depuis un téléphone Android, même sans réseau, et les superviseurs suivent l'activité et exportent des rapports.

## Fonctionnalités

- **Authentification et rôles** : comptes gardien, superviseur et administrateur (mots de passe hachés avec Argon2).
- **Entrées et sorties de véhicules** : photo, lecture automatique de la plaque par OCR sur le téléphone (ML Kit).
- **Mode hors ligne** : les saisies sont stockées en SQLite sur le téléphone, puis synchronisées au retour du réseau.
- **Suivi et recherche** : tableau de bord du jour, recherche et historique des passages.
- **Administration** : gestion des comptes et des contacts.
- **Rapports et exports** : exports CSV et PDF (générés avec Typst).

## Architecture

Monorepo npm workspaces :

| Dossier | Rôle | Stack |
|---|---|---|
| `backend/` | API REST | Fastify · Drizzle ORM · PostgreSQL · Zod · Sharp |
| `apps/guard/` | Application Android des gardiens | Expo · React Native · SQLite · ML Kit |
| `apps/supervisor/` | Application Android des superviseurs | Expo · React Native |
| `packages/contract/` | Contrat d'API OpenAPI partagé, tests de contrat, serveur mock | OpenAPI · Redocly |
| `packages/mobile-core/` | Code commun aux deux applications | TypeScript |
| `specs/` | Spécifications de chaque fonctionnalité (001 à 006) | |

Le contrat OpenAPI est la source de vérité : le backend et les applications le respectent, et la CI le vérifie à chaque push.

## Lancer le projet

Prérequis : Node.js 24 (voir `.nvmrc`), Docker.

```bash
npm install

# Base de données + API
cp backend/.env.example backend/.env
npm run db:up -w backend
npm run db:migrate -w backend
npm run db:seed -w backend
npm run dev -w backend

# Application gardien (Android)
npm run android -w apps/guard
```

## Qualité

```bash
npm run typecheck      # TypeScript strict sur tout le monorepo
npm run lint           # ESLint + Prettier
npm run lint:openapi   # validation du contrat OpenAPI
npm test               # Vitest (backend) et Jest (applications)
```

## Auteur

**Aymene Boukabou** · [github.com/aymenebk](https://github.com/aymenebk)
