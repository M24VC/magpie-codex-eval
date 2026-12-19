# Changelog

## 0.2.0

- Updated the embedded Dubias fingerprint bank to the 2026-12-18 build with 84 models, including `gemini-helium`, `deepseek-v4.1-flash-1214`, and expanded GPT references.
- Added the transition-aware shortlist reranker used by the current Dubias detector.
- Added a fingerprint-bank status line and one-click update from the official Dubias sources, with SHA-256 validation and an offline embedded fallback.
- Added alias handling for the 1017 and 1214 DeepSeek Flash snapshots.

## 0.1.1

- Fixed API calls behind Magpie's `page.service` proxy prefix, which caused `Failed to fetch` in `magpie web` and remote Magpie pages.
- Added GitHub Packages publishing through GitHub Actions.
- Added a versioned GitHub Release source archive.

## 0.1.0

- Initial Magpie page plugin with per-account candy, fingerprint, and pelican evaluations.
- Added account/model catalog discovery and `X-Magpie-Account` pinning.
- Added English, Traditional Chinese, and Simplified Chinese UI.
