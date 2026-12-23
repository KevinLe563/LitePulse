// Without this, the buttons lead to the page of the latest release on GitHub. With it, they
// download the installer from there right away.
const LATEST = 'https://api.github.com/repos/LiteSuite/LitePulse/releases/latest'

async function findInstaller() {
  const response = await fetch(LATEST, { signal: AbortSignal.timeout(4000) })
  const { assets } = await response.json()
  return assets.find(({ name }) => name.endsWith('.exe')).browser_download_url
}

for (const button of document.querySelectorAll('[data-installer]')) {
  button.addEventListener('click', async (event) => {
    // Such as for opening the page in another tab.
    if (event.ctrlKey || event.shiftKey || event.metaKey) return
    event.preventDefault()
    location.href = await findInstaller().catch(() => button.href)
  })
}
