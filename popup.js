// Spanish Learning Extension - Popup Script
document.addEventListener('DOMContentLoaded', () => {
  const enabledToggle = document.getElementById('enabled');
  const samplingRateSlider = document.getElementById('samplingRate');
  const rateValueDisplay = document.getElementById('rateValue');
  const phrasesToggle = document.getElementById('phrasesEnabled');
  const statusDot = document.getElementById('statusDot');
  const statusText = document.getElementById('statusText');

  // Default settings
  const DEFAULT_SETTINGS = {
    enabled: true,
    samplingRate: 10,
    phrasesEnabled: false
  };

  // Load settings
  chrome.storage.sync.get(DEFAULT_SETTINGS, (settings) => {
    enabledToggle.checked = settings.enabled;
    samplingRateSlider.value = settings.samplingRate;
    rateValueDisplay.textContent = `${settings.samplingRate}%`;
    phrasesToggle.checked = settings.phrasesEnabled;
    updateStatus(settings.enabled);
  });

  // Update status indicator
  function updateStatus(enabled) {
    if (enabled) {
      statusDot.classList.remove('disabled');
      statusText.textContent = 'Active on X.com';
    } else {
      statusDot.classList.add('disabled');
      statusText.textContent = 'Disabled';
    }
  }

  // Save settings
  function saveSettings() {
    const settings = {
      enabled: enabledToggle.checked,
      samplingRate: parseInt(samplingRateSlider.value, 10),
      phrasesEnabled: phrasesToggle.checked
    };
    chrome.storage.sync.set(settings);
    updateStatus(settings.enabled);
  }

  // Event listeners
  enabledToggle.addEventListener('change', saveSettings);
  phrasesToggle.addEventListener('change', saveSettings);

  samplingRateSlider.addEventListener('input', () => {
    rateValueDisplay.textContent = `${samplingRateSlider.value}%`;
  });

  samplingRateSlider.addEventListener('change', saveSettings);
});
