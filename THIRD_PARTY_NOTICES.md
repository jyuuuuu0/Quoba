# Third-party notices

Quoba downloads some command-line tools on the user's request. They are not bundled in the installer.
Each is downloaded from the project's GitHub release for the user's OS and CPU, verified against the
release's checksum file, and stored in Quoba's data folder (`tools/bin`). Its `LICENSE` file is
installed with it in `tools/licenses/<name>-LICENSE.txt`.

| Tool      | Source                                | License                                   |
| --------- | ------------------------------------- | ----------------------------------------- |
| discrawl  | https://github.com/openclaw/discrawl  | MIT, Copyright (c) 2026 Peter Steinberger |
| telecrawl | https://github.com/openclaw/telecrawl | MIT, Copyright (c) 2026 openclaw          |
| slacrawl  | https://github.com/openclaw/slacrawl  | MIT, Copyright (c) 2026 Vincent Koc       |
| notcrawl  | https://github.com/openclaw/notcrawl  | MIT, Copyright (c) 2026 Vincent Koc       |
