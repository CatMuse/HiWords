<div align="center">
	<h1>HiWords - Smart Vocabulary Manager for Obsidian</h1>
	<img src="https://img.shields.io/github/downloads/CatMuse/HiWords/total" alt="GitHub Downloads (all assets, all releases)" />
	<img src="https://img.shields.io/github/v/release/CatMuse/HiWords" alt="GitHub release (latest by date)" />
	<img src="https://img.shields.io/github/last-commit/CatMuse/HiWords" alt="GitHub last commit" />
	<img src="https://img.shields.io/github/issues/CatMuse/HiWords" alt="GitHub issues" />
	<img src="https://img.shields.io/github/stars/CatMuse/HiWords?style=social" alt="GitHub stars" />
</div>

---

[简体中文](./README-ZH.md) | English

An intelligent Obsidian plugin that transforms your reading into an immersive vocabulary learning experience. HiWords automatically highlights unfamiliar words from your custom vocabulary books, provides instant definitions on hover, and helps you master new words effortlessly while reading.

![Screenshot](docs/screenshot.jpg)

---

The add-word dialog accepts enabled Canvas books and valid word-type `.hiwords` books. Person, concept, custom-type, and invalid files are excluded. For `.hiwords`, words, aliases, and definitions are saved using the existing card format; colors follow the book display settings. Duplicate words are rejected without replacing existing cards.

## 📚 Canvas-Based Vocabulary Management

Manage your vocabulary books using Obsidian's powerful Canvas feature. You can freely arrange vocabulary cards on Canvas with drag-and-drop, create multiple independent vocabulary books for different topics, languages, or learning goals, and use node colors to categorize words by difficulty, topic, or mastery level. All changes to your vocabulary books are automatically synced and reflected in your reading highlights.

![Vocabulary Management](docs/vocabulary_management.jpg)

---

## Web page vocabulary highlighting

Enable the **Web viewer** core plugin on desktop, then turn on **Settings → HiWords → Highlighting and display → Web page highlighting**, with **Enable auto highlight** also on. Web highlighting is off by default. Once enabled, it processes existing and newly opened HTTP/HTTPS pages in Web viewer.

- Uses your vocabulary, aliases, colors, and mastery filtering. Vault folder inclusion/exclusion rules do not apply to web pages.
- Handles ordinary page text, dynamically added text, navigation, reloads, and vocabulary updates. Work is batched locally without changing the page's text nodes.
- Supports underline, dotted, wavy, and background styles. Bold falls back to a background on web pages.
- Opening the HiWords sidebar while browsing a page lists all matched vocabulary in the loaded page text, deduplicated across occurrences and aliases, with learning/mastered tabs. Dynamic content and page changes update the list. Clicking a highlighted word expands its card within the full list. Click the sidebar word to hear pronunciation, or mark/unmark it as mastered to update webpage highlights. Normal links keep their navigation; use Alt / Option + click to inspect highlighted words inside links. Switching web tabs or navigating replaces the previous page list. With web highlighting enabled, an open sidebar continues collecting words even when auto highlighting is off. Only text already loaded into the page is included; content loaded later appears as it arrives. Hover over a highlighted word to use the same definition popover as notes, including its sections, pronunciation, mastery, notes, sentences, and vault context. When selection translate is enabled, selecting up to 500 characters automatically opens the existing translation popover and translates using your configured AI service and target language. Its add-to-vocabulary action carries the selected context and translation into the existing editor. Reader view, Canvas web cards, mobile, nested iframes, Shadow DOM, and image text are not supported.
- Skips code, form controls, editable regions, and hidden content. Matching is per text node, so words/phrases split across markup are not matched. Individual text nodes over 200,000 characters are skipped.

Privacy: automatic highlighting and hover definitions stay local. With selection translate enabled, selecting text automatically sends the selected text (with your configured prompt/target language) to your configured AI provider. Surrounding page context is not sent by this translation action. Nothing is saved to the vault until you confirm the vocabulary editor. Pages receive only matching ranges and colors for their own text, plus opaque local word tokens, not the full vocabulary, definitions, file paths, or keys. Sidebar pronunciation uses your existing TTS service only when you click the pronunciation control. Turning off web highlighting, auto highlighting, or the plugin removes its page highlights and observers.

This feature depends on the desktop Web viewer's internal web container and Chromium's CSS Custom Highlight API. Unsupported versions are skipped.

---

## 🎯 Smart Highlighting System

HiWords intelligently highlights vocabulary words in your notes, making it easy to spot and review words you're learning. It instantly recognizes and highlights words from your vocabulary books as you read, with highlight colors matching your Canvas node colors for visual consistency. You can flexibly choose to highlight in all files, specific folders, or exclude certain paths. Built on CodeMirror 6 for smooth performance even with large documents.

Supports not only editing mode but also perfectly supports Markdown reading mode and PDF file highlighting, providing a consistent learning experience across all reading scenarios.

![PDF Support](docs/pdf_support.jpg)

---

## 💡 Instant Definitions on Hover

Simply hover over any highlighted word to instantly view detailed definitions with Markdown formatting support, without leaving your current document. You can mark words as mastered directly in the popup, click the word to hear pronunciation (supports custom TTS services, defaults to English pronunciation), and the popup interface seamlessly adapts to your Obsidian theme for a consistent visual experience.

---

## 🤖 AI-Powered Definitions

Configure your preferred AI service (supports OpenAI, Anthropic, and other compatible formats) to let AI automatically generate contextual definitions. You can customize prompt templates using `{{word}}` and `{{sentence}}` variables, quickly generate AI definitions when adding new words, helping you better understand words in specific contexts.

![AI Integration](docs/ai_integration.jpg)

---

## 📋 Sidebar Vocabulary View

Open the sidebar with a quick command to track your vocabulary learning and see all words in the current document at a glance. Click any word to hear pronunciation, with colors matching Canvas node colors. You can toggle mastered words visibility to focus on active learning, and the list automatically updates in real-time as you edit or switch documents.

---

## ⚡ Quick Word Management

Select any text and right-click to quickly add it to your vocabulary book, or use `Ctrl/Cmd+P` to add selected words via the command palette. The plugin intelligently detects if a word already exists and automatically switches to edit mode, capturing surrounding sentences for better context when adding. Supports efficient management of multiple words across different vocabulary books.

![Quick Add](docs/quick_add.jpg)

---

## 🚀 Getting Started

### Installation

**From Obsidian Community Plugins (Recommended)**

1. Open Obsidian Settings → Community Plugins
2. Search for "HiWords"
3. Click Install, then Enable

### Creating Your First Vocabulary Book

1. **Create a Canvas file**

   - Right-click in file explorer → New Canvas
   - Name it (e.g., `English Vocabulary.canvas`)

2. **Add vocabulary cards**

   - Create text nodes with this format:

   ```
   
   serendipity
   *serendipitous, serendipitously*
   
   **n.** The ability to make fortunate discoveries by accident
   
   **Example:** The discovery of penicillin was a fortunate serendipity.
   
   ```

3. **Organize with colors**

   - Click nodes to set card colors
   - Use colors to categorize by difficulty, topic, or mastery

4. **Link to HiWords**

   - Open HiWords settings
   - Add your Canvas file as a vocabulary book
   - Start reading and watch words highlight automatically!

> **Tips**: You can directly drag files into Canvas, and HiWords will automatically parse the file content and add it to your vocabulary book. Configure file node mode in HiWords settings to choose filename only or with aliases.

---

## ⚙️ Configuration

### Highlighting Settings

- **Enable Auto Highlighting**: Toggle automatic word highlighting
- **Highlight Style**: Choose highlight display style, supports background highlight, underline, bold, and more
- **Highlight Scope**: All files (default), only specific folders, or exclude specific folders

### Hover Popup Settings

- **Show on Hover**: Enable/disable definition popups
- **Blur Definitions**: Blur definitions until you hover (for active recall practice)
- **TTS Template**: Customize pronunciation service URL

### AI Assistant Settings

- **Provider**: OpenAI-compatible, Anthropic, Gemini, or custom. Each provider retains its own URL, secret reference, model, and extra request parameters when you switch. Existing active configuration is preserved on upgrade.
- **API protocol** (custom): Explicitly select OpenAI Chat Completions, Anthropic Messages, or Gemini GenerateContent. Legacy custom configurations keep their previous URL-based protocol until you choose one.
- **Advanced options**: Provider presets keep the API address and JSON request parameters on a separate page. Custom services show their protocol and address directly. Definition and translation prompts also open on separate pages, keeping the main screen focused on connection and feature switches.
- **API URL**: Your API base URL or full generation endpoint, without credentials, query parameters, or fragments. Version paths are preserved without duplication.
- **API Key**: Select an authentication key stored in Obsidian SecretStorage (Obsidian 1.13.0 or newer). HiWords stores only the secret ID in its settings. Legacy plaintext keys are removed on upgrade; select a secret again to resume AI features.
- **Model**: Enter a model ID manually, or select **Refresh models → Choose model**. Refresh requests only the provider's model list, never replaces your current selection, and runs only when you select it. Providers without a model-list endpoint still support manual entry. A listed model may not be available to your account; test it to verify.
- **Test connection**: Sends a short prompt to the selected model using the same request layer as definitions and translation. It includes no note content by default and may incur a charge. Extra request parameters also apply to this test. Results show the model and elapsed time, and become invalid when configuration changes.
- AI requests have a 45-second wait limit. Obsidian cannot cancel the underlying transport, so a timed-out request may still finish at the provider. Generation requests are not automatically retried, to avoid duplicate billing; retry manually if needed. Gemini authentication is sent in a header rather than the URL.
- **OpenAI request parameters**: All OpenAI-format requests use `max_completion_tokens`, without an injected temperature or model-name checks. The default completion budget is at least 4,096 tokens to leave room for reasoning; this is an upper bound, not a fixed charge. Extra request parameters are applied as entered. If your saved parameters contain `max_tokens` or other unsupported fields, reconfigure them in advanced options; HiWords does not automatically translate or remove legacy parameters.
- **Custom Prompt**: Design your prompt with `{{word}}` and `{{sentence}}` placeholders

### Canvas Settings

- **Auto Layout**: Automatically arrange new vocabulary cards
- **Card Size**: Set default width and height for vocabulary cards
- **File Node Mode**: Choose how to parse file nodes (filename only or with aliases)

### Mastery Tracking

- **Enable Mastery Feature**: Track which words you've mastered
- **Show Mastered in Sidebar**: Display or hide mastered words in the sidebar view

---

## 🎯 Usage Tips

### Organizing Vocabulary Books

- **By Language**: Create separate books for different languages
- **By Topic**: Organize words by subject (business, academic, casual, etc.)
- **By Source**: Keep words from different books or courses separate
- **By Difficulty**: Use colors to mark beginner, intermediate, and advanced words

### Effective Learning Workflow

1. **Read naturally** - Let HiWords highlight words automatically
2. **Hover to review** - Check definitions without breaking flow
3. **Mark mastered** - Track your progress as you learn
4. **Add new words** - Right-click or use quick commands to add unfamiliar words
5. **Use AI assistance** - Generate contextual definitions for better understanding

---

## 📝 Commands

Access these commands via `Ctrl/Cmd+P`:

- **Refresh Vocabulary** - Reload all vocabulary books
- **Show Vocabulary Sidebar** - Open the sidebar view
- **Add Selected Word** - Add selected text to vocabulary

---

## 🔒 Privacy & Security

Vocabulary data and vault-context searches stay in your vault, with no telemetry. AI features require a configured provider and key. Requesting a definition sends the word and any supplied sentence; generating a card draft sends its title; using selection translation sends the selected text to your configured AI provider. Provider data-retention policies apply to these requests. Review AI drafts before applying them.

Playing pronunciation sends the word to the configured TTS service (Youdao by default). Cards with remote image URLs load those images from their hosts when displayed.

---

## 🤝 Support

If you find HiWords helpful, please consider supporting its development:

- [☕ Buy me a coffee on Ko-fi](https://ko-fi.com/catmuse)
- [⭐ Star the project on GitHub](https://github.com/CatMuse/HiWords)
- [🐛 Report issues or suggest features](https://github.com/CatMuse/HiWords/issues)

---

## 📄 License

MIT License - feel free to use and modify as needed.

---

**Made with ❤️ by [CatMuse](https://github.com/CatMuse)**

### Offline MDX dictionary lookup

Place each dictionary's `.mdx` and `.css` files together in a vault folder, for example `Dictionaries/open-learner/`. Under **Settings → HiWords → Word books**, search and select **Dictionary directory**, just like Obsidian’s template folder picker. The dictionary is discovered, validated and enabled automatically. Missing or invalid resources show an error without replacing the working selection. If several MDX files are found, select the subfolder containing the desired dictionary. Clear the folder to disable. Select a word or short phrase to query offline, without enabling AI.

The compact selection card shows pronunciation, up to three meanings and word forms. Select **Details** to open the **Dictionary** tab in the existing floating panel. **AI explanation** runs only when selected; switching tabs preserves results and reading positions, and dictionary links support Back. Full dictionary HTML and same-directory CSS appear in an isolated frame. Internal entry links, redirects and HTML disclosures are supported. Open-learner-dict uses a compact Simplified Chinese reading layout without its Traditional Chinese toggle. The add button opens the existing vocabulary editor with plain dictionary text; selecting part of the entry uses that text instead. MDX files are read-only and never become highlighting books automatically.

The initial reader supports unencrypted UTF-8 MDX 2.0 with zlib or uncompressed blocks, up to 256 MB per file. MDD images/audio, dictionary JavaScript, encrypted dictionaries, MDX 1.x/3.x, other encodings and LZO are not supported. Scripts and remote resources are blocked. Pronunciation still uses the configured TTS service only when requested. Missing/corrupt/unsupported dictionaries show an error without sending the selection to AI; a lookup miss uses AI only if selection translation is enabled.

Indexes load on demand and stay in memory until the file changes, the directory is reselected or the plugin reloads. Existing HiDict configuration remains readable for compatibility, but its settings entry is hidden; explicitly choosing an MDX dictionary retires that selection. See [MDX support](docs/mdx-dictionaries.md).

### Simplified language vocabulary editor

Language `.hiwords` books use five editing sections: **Basic information**, **Definition**, **Example**, **Collocations and related words**, and **Usage tips**. Optional CEFR, topic, usage guidance and cautions are supported alongside frequency. Personal notes remain separate. Pronunciation, examples, collocations, word family and synonyms/antonyms use the existing shared lexical fields. Empty English explanations, pronunciation-independent settings, illustrations and existing extended fields can be expanded when needed. Existing v3 vocabulary content is preserved; no automatic bulk conversion or field deletion occurs. New AI card drafts use the concise content contract and do not generate frequency.

### Dictionary favorites and graded vocabulary

Open-learner-dict cards and dictionary details support favorites. The first favorite creates a `.favorites.hiwords` file next to the MDX, preserving complete parsed lexical content and enabling highlighting. Open it in the existing HiWords editor. Personal notes and reading sentences retain their sources separately; opening an input form does not collect a word. Field management controls reading visibility and AI eligibility. AI drafts have per-field review with existing content unchecked by default.

To reproduce graded packs from matching release data, run `python3 scripts/extract-anki-members.py RELEASE_DIR`, then `node scripts/build-open-learner-packs.mjs --source RELEASE_DIR --output NEW_DIR`. The converter follows Anki membership and writes regular `.hiwords` packs with attribution and a conversion report into a new directory. Packs are not all enabled automatically. See [execution tasks](docs/unified-vocabulary-tasks.md) and [field contract](docs/lexical-fields.md).
