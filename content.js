// Spanish Learning Extension - Content Script
(function() {
  'use strict';

  // Default settings
  const DEFAULT_SETTINGS = {
    enabled: true,
    samplingRate: 10,
    phrasesEnabled: false
  };

  let settings = { ...DEFAULT_SETTINGS };
  let translationCache = new Map();
  let processedElements = new WeakSet();

  // Load settings from storage
  function loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (result) => {
        settings = result;
        resolve(settings);
      });
    });
  }

  // Listen for settings changes
  chrome.storage.onChanged.addListener((changes) => {
    for (const key in changes) {
      settings[key] = changes[key].newValue;
    }
  });

  // Check if word is a proper noun (capitalized and not at sentence start)
  function isProperNoun(word, isFirstWord) {
    if (isFirstWord) return false;
    return /^[A-Z][a-z]+$/.test(word);
  }

  // Check if word should be skipped
  function shouldSkipWord(word) {
    // Skip @mentions
    if (word.startsWith('@')) return true;
    // Skip #hashtags
    if (word.startsWith('#')) return true;
    // Skip URLs
    if (word.startsWith('http') || word.includes('.com') || word.includes('.org')) return true;
    // Skip numbers
    if (/^\d+$/.test(word)) return true;
    // Skip very short words
    if (word.length < 2) return true;
    // Skip emojis and special characters
    if (!/^[a-zA-Z'-]+$/.test(word)) return true;
    return false;
  }

  // Translate word using dictionary or API
  async function translateWord(word) {
    const lowerWord = word.toLowerCase();

    // Check cache first
    if (translationCache.has(lowerWord)) {
      return translationCache.get(lowerWord);
    }

    // Check dictionary
    if (typeof DICTIONARY !== 'undefined' && DICTIONARY[lowerWord]) {
      const translation = DICTIONARY[lowerWord];
      translationCache.set(lowerWord, translation);
      return translation;
    }

    // API fallback (MyMemory)
    try {
      const response = await fetch(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|es`
      );
      const data = await response.json();
      if (data.responseStatus === 200 && data.responseData.translatedText) {
        const translation = data.responseData.translatedText.toLowerCase();
        // Don't cache if it's the same as input (failed translation)
        if (translation !== lowerWord) {
          translationCache.set(lowerWord, translation);
          // Also cache to localStorage for persistence
          try {
            const cached = JSON.parse(localStorage.getItem('spanishLearningCache') || '{}');
            cached[lowerWord] = translation;
            localStorage.setItem('spanishLearningCache', JSON.stringify(cached));
          } catch (e) {}
          return translation;
        }
      }
    } catch (error) {
      console.log('Translation API error:', error);
    }

    return null;
  }

  // Load cached translations from localStorage
  function loadCachedTranslations() {
    try {
      const cached = JSON.parse(localStorage.getItem('spanishLearningCache') || '{}');
      for (const [key, value] of Object.entries(cached)) {
        translationCache.set(key, value);
      }
    } catch (e) {}
  }

  // Find and replace phrases in text
  function findPhrases(text) {
    if (!settings.phrasesEnabled || typeof PHRASES === 'undefined') {
      return [];
    }

    const foundPhrases = [];
    const lowerText = text.toLowerCase();

    // Sort phrases by length (longest first) to match longer phrases first
    const sortedPhrases = Object.keys(PHRASES).sort((a, b) => b.length - a.length);

    for (const phrase of sortedPhrases) {
      let startIndex = 0;
      while ((startIndex = lowerText.indexOf(phrase, startIndex)) !== -1) {
        // Check if this position overlaps with already found phrases
        const overlaps = foundPhrases.some(
          fp => (startIndex >= fp.start && startIndex < fp.end) ||
                (startIndex + phrase.length > fp.start && startIndex + phrase.length <= fp.end)
        );

        if (!overlaps && Math.random() * 100 < settings.samplingRate) {
          foundPhrases.push({
            start: startIndex,
            end: startIndex + phrase.length,
            original: text.substring(startIndex, startIndex + phrase.length),
            translation: PHRASES[phrase]
          });
        }
        startIndex += phrase.length;
      }
    }

    return foundPhrases;
  }

  // Create translated span element
  function createTranslatedSpan(original, translation) {
    const span = document.createElement('span');
    span.className = 'spanish-learning-word';
    span.textContent = translation;
    span.dataset.original = original;
    span.title = original;
    return span;
  }

  // Process a text node
  async function processTextNode(textNode) {
    if (!settings.enabled) return;

    const text = textNode.textContent;
    if (!text || text.trim().length === 0) return;

    // Find phrases first (if enabled)
    const phrases = findPhrases(text);

    // Build a set of positions covered by phrases
    const phraseCoverage = new Set();
    phrases.forEach(p => {
      for (let i = p.start; i < p.end; i++) {
        phraseCoverage.add(i);
      }
    });

    // Split text into words while preserving positions
    const wordRegex = /\S+/g;
    const words = [];
    let match;
    while ((match = wordRegex.exec(text)) !== null) {
      words.push({
        word: match[0],
        start: match.index,
        end: match.index + match[0].length
      });
    }

    // Determine which words to translate (excluding those in phrases)
    const wordsToTranslate = [];
    for (let i = 0; i < words.length; i++) {
      const { word, start, end } = words[i];

      // Skip if word is covered by a phrase
      const coveredByPhrase = Array.from({ length: end - start }, (_, k) => start + k)
        .some(pos => phraseCoverage.has(pos));
      if (coveredByPhrase) continue;

      // Clean word (remove punctuation)
      const cleanWord = word.replace(/^[^\w]+|[^\w]+$/g, '');
      if (shouldSkipWord(cleanWord)) continue;
      if (isProperNoun(cleanWord, i === 0)) continue;

      // Random sampling
      if (Math.random() * 100 >= settings.samplingRate) continue;

      const translation = await translateWord(cleanWord);
      if (translation && translation !== cleanWord.toLowerCase()) {
        wordsToTranslate.push({
          original: word,
          cleanWord,
          translation,
          start,
          end
        });
      }
    }

    // If nothing to translate, skip
    if (wordsToTranslate.length === 0 && phrases.length === 0) return;

    // Combine phrases and words, sort by position
    const allReplacements = [
      ...phrases.map(p => ({ ...p, type: 'phrase' })),
      ...wordsToTranslate.map(w => ({ ...w, type: 'word' }))
    ].sort((a, b) => a.start - b.start);

    // Build new content
    const fragment = document.createDocumentFragment();
    let lastEnd = 0;

    for (const replacement of allReplacements) {
      // Add text before this replacement
      if (replacement.start > lastEnd) {
        fragment.appendChild(document.createTextNode(text.substring(lastEnd, replacement.start)));
      }

      // Add the translated span
      const original = replacement.type === 'phrase' ? replacement.original : replacement.original;
      const translation = replacement.translation;

      // Preserve original casing/punctuation for words
      if (replacement.type === 'word') {
        const prefix = replacement.original.match(/^[^\w]*/)[0];
        const suffix = replacement.original.match(/[^\w]*$/)[0];

        // Match original casing
        let finalTranslation = translation;
        if (replacement.cleanWord[0] === replacement.cleanWord[0].toUpperCase()) {
          finalTranslation = translation.charAt(0).toUpperCase() + translation.slice(1);
        }

        if (prefix) fragment.appendChild(document.createTextNode(prefix));
        fragment.appendChild(createTranslatedSpan(replacement.cleanWord, finalTranslation));
        if (suffix) fragment.appendChild(document.createTextNode(suffix));
      } else {
        // Phrase - match original casing of first letter
        let finalTranslation = translation;
        if (replacement.original[0] === replacement.original[0].toUpperCase()) {
          finalTranslation = translation.charAt(0).toUpperCase() + translation.slice(1);
        }
        fragment.appendChild(createTranslatedSpan(replacement.original, finalTranslation));
      }

      lastEnd = replacement.end;
    }

    // Add remaining text
    if (lastEnd < text.length) {
      fragment.appendChild(document.createTextNode(text.substring(lastEnd)));
    }

    // Replace the text node
    textNode.parentNode.replaceChild(fragment, textNode);
  }

  // Process a tweet element
  async function processTweet(tweetElement) {
    if (processedElements.has(tweetElement)) return;
    processedElements.add(tweetElement);

    // Get all text nodes
    const walker = document.createTreeWalker(
      tweetElement,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode: (node) => {
          // Skip if parent is already a translated span
          if (node.parentElement?.classList?.contains('spanish-learning-word')) {
            return NodeFilter.FILTER_REJECT;
          }
          // Skip empty nodes
          if (!node.textContent.trim()) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      textNodes.push(node);
    }

    // Process each text node
    for (const textNode of textNodes) {
      await processTextNode(textNode);
    }
  }

  // Find and process all tweets
  function processAllTweets() {
    if (!settings.enabled) return;

    // Tweet text selector for X.com
    const tweetTexts = document.querySelectorAll('[data-testid="tweetText"]');
    tweetTexts.forEach(processTweet);
  }

  // Debounce function
  function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  // Initialize MutationObserver
  function initObserver() {
    const debouncedProcess = debounce(processAllTweets, 300);

    const observer = new MutationObserver((mutations) => {
      let shouldProcess = false;

      for (const mutation of mutations) {
        if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
          for (const node of mutation.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              // Check if this contains tweet text
              if (node.querySelector?.('[data-testid="tweetText"]') ||
                  node.matches?.('[data-testid="tweetText"]')) {
                shouldProcess = true;
                break;
              }
            }
          }
        }
        if (shouldProcess) break;
      }

      if (shouldProcess) {
        debouncedProcess();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    return observer;
  }

  // Initialize extension
  async function init() {
    console.log('Spanish Learning Extension: Initializing...');

    await loadSettings();
    loadCachedTranslations();

    // Initial processing
    processAllTweets();

    // Watch for new tweets
    initObserver();

    console.log('Spanish Learning Extension: Ready!');
  }

  // Start when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
