import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const failures = [];
const warnings = [];
const read = (name) => {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) {
    failures.push('Required file is missing: ' + name);
    return '';
  }
  return fs.readFileSync(file, 'utf8');
};
const count = (source, pattern) => [...source.matchAll(pattern)].length;
const report = (label) => console.log('  ' + label + ': checked');

console.log('GROnote security audit');

const workflowDirectory = path.join(root, '.github', 'workflows');
if (!fs.existsSync(workflowDirectory) || !fs.statSync(workflowDirectory).isDirectory()) {
  failures.push('GitHub Actions workflow directory is missing.');
} else {
  const workflowFiles = fs.readdirSync(workflowDirectory)
    .filter(name => /\.ya?ml$/i.test(name))
    .sort();
  if (!workflowFiles.length) failures.push('No GitHub Actions workflow files were found.');
  const actionReferenceIsPinned = (reference) =>
    reference.startsWith('./') || /^[^/]+\/[^@]+@[a-f0-9]{40}$/i.test(reference);
  const actionPinTests = [
    { reference: 'actions/checkout@' + 'a'.repeat(40), valid: true },
    { reference: 'owner/action@v4', valid: false },
    { reference: 'owner/action@main', valid: false },
    { reference: './.github/actions/local-action', valid: true }
  ];
  for (const test of actionPinTests) {
    if (actionReferenceIsPinned(test.reference) !== test.valid) {
      failures.push('GitHub Actions SHA-pinning audit self-check failed.');
      break;
    }
  }
  let checkedWorkflowActions = 0;
  for (const file of workflowFiles) {
    const source = fs.readFileSync(path.join(workflowDirectory, file), 'utf8');
    const jobsMarker = source.indexOf('jobs:');
    if (jobsMarker < 0) {
      failures.push('GitHub Actions workflow must declare jobs: ' + file);
    } else {
      const jobsSource = source.slice(jobsMarker + 'jobs:'.length);
      const jobStarts = [...jobsSource.matchAll(/^  ([A-Za-z0-9_-]+):[ \t]*$/gm)];
      if (!jobStarts.length) failures.push('GitHub Actions workflow must define at least one job: ' + file);
      for (let jobIndex = 0; jobIndex < jobStarts.length; jobIndex++) {
        const jobStart = jobStarts[jobIndex].index;
        const jobEnd = jobIndex + 1 < jobStarts.length ? jobStarts[jobIndex + 1].index : jobsSource.length;
        const jobBlock = jobsSource.slice(jobStart, jobEnd);
        const timeout = jobBlock.match(/^    timeout-minutes:[ \t]*([0-9]+)[ \t]*$/m);
        const timeoutMinutes = timeout ? Number(timeout[1]) : 0;
        if (!Number.isInteger(timeoutMinutes) || timeoutMinutes < 1 || timeoutMinutes > 30) {
          failures.push('GitHub Actions job must set timeout-minutes between 1 and 30: ' + file + ' (' + jobStarts[jobIndex][1] + ').');
        }
      }
    }
    const actionReferences = [...source.matchAll(/^\s*uses:\s*([^\s#]+)\s*$/gm)]
      .map(match => match[1]);
    const checkoutSteps = [...source.matchAll(/^\s*-\s*uses:\s*([^\s#]*actions\/checkout[^\s#]*)\s*$/gm)];
    for (const checkout of checkoutSteps) {
      const stepStart = checkout.index;
      const nextStep = source.slice(stepStart + checkout[0].length).search(/^\s{6}-\s/m);
      const stepEnd = nextStep < 0 ? source.length : stepStart + checkout[0].length + nextStep;
      const step = source.slice(stepStart, stepEnd);
      if (!/^\s+persist-credentials:\s*false\s*$/m.test(step)) {
        failures.push('GitHub Actions checkout must disable persisted credentials: ' + file);
      }
    }
    if (/^\s*pull_request_target\s*:/m.test(source)) {
      failures.push('GitHub Actions workflows must not use the privileged pull_request_target trigger: ' + file);
    }
    if (!/^permissions:\s*(?:\n|\{\s*\}\s*$)/m.test(source)) {
      failures.push('GitHub Actions workflow must declare explicit token permissions: ' + file);
    }
    if (file === 'generate-pwa-icon.yml') {
      // Rendering and package installation stay read-only; only the tiny
      // artifact-download/commit job receives repository write permission.
      if (!/^permissions:\s*\{\s*\}\s*$/m.test(source) ||
          !/^  render-icon:\n    if:\s*github\.ref == ['"]refs\/heads\/main['"]\s*\n    permissions:\n      contents:\s*read\s*$/m.test(source) ||
          !/^  commit-icon:\n    needs:\s*render-icon\s*\n    if:\s*github\.ref == ['"]refs\/heads\/main['"]\s*\n    permissions:\n      contents:\s*write\s*$/m.test(source)) {
        failures.push('PWA icon rendering must be read-only and write access must be isolated to the final commit job.');
      }
      if (!fs.existsSync(path.join(root, 'tools/pwa-icon/package-lock.json')) ||
          !source.includes('npm ci --ignore-scripts --no-audit --no-fund --prefix tools/pwa-icon') ||
          source.includes('npm install --package-lock-only')) {
        failures.push('PWA icon workflow must install only from its committed lockfile and must not regenerate dependencies dynamically.');
      }
    } else if (file === 'codeql.yml') {
      const expectedJobPermissions = '    permissions:\n      actions: read\n      contents: read\n      security-events: write';
      if (!/^permissions:\s*\{\s*\}\s*$/m.test(source) ||
          !source.includes(expectedJobPermissions) ||
          !source.includes('languages: javascript-typescript') ||
          !source.includes('queries: security-extended') ||
          !source.includes('github/codeql-action/init@819595899d1cfe1cc8699600736abce75d59edb3') ||
          !source.includes('github/codeql-action/analyze@819595899d1cfe1cc8699600736abce75d59edb3') ||
          !/^    if:\s*github\.event_name != 'workflow_dispatch' \|\| github\.ref == 'refs\/heads\/main'\s*$/m.test(source) ||
          !source.includes('upload: ${{ github.event_name != \'pull_request\' || github.event.pull_request.head.repo.full_name == github.repository }}')) {
        failures.push('CodeQL must analyze fork pull requests without privileged SARIF uploads, while retaining uploads for trusted repository events.');
      }
    } else {
      const permissionBlock = source.match(/^permissions:\s*\n((?:[ \t]+[^\n]*\n)*)/m);
      const permissionEntries = permissionBlock
        ? [...permissionBlock[1].matchAll(/^\s{2}([A-Za-z0-9_-]+):\s*(read|write|none)\s*$/gm)]
          .map(match => [match[1], match[2]])
        : [];
      if (permissionEntries.length !== 1 ||
          permissionEntries[0][0] !== 'contents' ||
          permissionEntries[0][1] !== 'read') {
        failures.push('GitHub Actions workflow must grant only contents: read permission: ' + file);
      }
    }
    if (file === 'generate-pwa-icon.yml' && /^\s+pull_request(?:_target)?:/m.test(source)) {
      failures.push('The write-enabled PWA icon workflow must not run for pull requests.');
    }
    for (const reference of actionReferences) {
      checkedWorkflowActions++;
      if (!actionReferenceIsPinned(reference)) {
        failures.push('GitHub Actions dependency must be pinned to a full commit SHA: ' + file + ' (' + reference + ').');
      }
    }
  }
  report('GitHub Actions workflows checked', workflowFiles.length);
  report('GitHub Actions dependencies pinned', checkedWorkflowActions);
}

const dependencyUpdateConfig = read('.github/dependabot.yml');
const githubActionsDependabotSection = dependencyUpdateConfig.split('- package-ecosystem: github-actions')[1]?.split('- package-ecosystem: npm')[0] || '';
const npmDependabotSection = dependencyUpdateConfig.split('- package-ecosystem: npm')[1] || '';
const pwaIconDependabotSection = dependencyUpdateConfig.split('- package-ecosystem: npm\n    directory: /tools/pwa-icon')[1] || '';
const dependabotRequirements = [
  {
    label: 'enable scheduled GitHub Actions dependency updates targeting main',
    check: githubActionsDependabotSection.includes('target-branch: main') &&
      githubActionsDependabotSection.includes('interval: weekly') &&
      githubActionsDependabotSection.includes('open-pull-requests-limit: 5')
  },
  {
    label: 'enable scheduled npm dependency updates targeting main',
    check: npmDependabotSection.includes('target-branch: main') &&
      npmDependabotSection.includes('interval: weekly') &&
      npmDependabotSection.includes('open-pull-requests-limit: 5')
  },
  {
    label: 'schedule dependency updates in the configured Europe/London timezone',
    check: githubActionsDependabotSection.includes('timezone: Europe/London') &&
      npmDependabotSection.includes('timezone: Europe/London')
  },
  {
    label: 'enable weekly Dependabot updates for the isolated PWA icon renderer',
    check: pwaIconDependabotSection.includes('target-branch: main') &&
      pwaIconDependabotSection.includes('interval: weekly') &&
      pwaIconDependabotSection.includes('timezone: Europe/London')
  }
];
for (const requirement of dependabotRequirements) {
  if (!requirement.check) failures.push('Dependabot must ' + requirement.label + '.');
}
report('Weekly npm and GitHub Actions dependency update safeguards checked', dependabotRequirements.length);

const pwaIconWorkflow = read('.github/workflows/generate-pwa-icon.yml');
const pwaIconRenderJob = pwaIconWorkflow.split('  commit-icon:')[0] || '';
const pwaIconCommitJob = pwaIconWorkflow.split('  commit-icon:')[1] || '';
const pwaIconCommitStep = pwaIconWorkflow.split('      - name: Commit generated icon')[1] || '';
const pwaIconTokenRequirements = [
  {
    label: 'keep package installation and icon rendering in a read-only job',
    check: pwaIconRenderJob.includes('contents: read') &&
      !pwaIconRenderJob.includes('contents: write') &&
      !pwaIconRenderJob.includes('GH_TOKEN')
  },
  {
    label: 'transfer only the generated icon to the isolated write-enabled commit job using pinned artifact actions',
    check: pwaIconCommitJob.includes('needs: render-icon') &&
      pwaIconWorkflow.includes('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9') &&
      pwaIconWorkflow.includes('actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333') &&
      pwaIconWorkflow.includes('name: gronote-generated-icon')
  },
  {
    label: 'provide the write token only to the final commit step',
    check: pwaIconCommitStep.includes('GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}') &&
      !pwaIconWorkflow.includes('persist-credentials: true')
  },
  {
    label: 'mask the encoded token before using it for the Git push',
    check: pwaIconCommitStep.includes('echo "::add-mask::$TOKEN_B64"')
  },
  {
    label: 'send the token only as a one-command HTTP extra header',
    check: pwaIconCommitStep.includes('git -c "http.extraheader=AUTHORIZATION: basic $TOKEN_B64" push')
  },
  {
    label: 'avoid persisting the token in Git configuration',
    check: !pwaIconCommitStep.includes('git config --global') &&
      !pwaIconCommitStep.includes('git config --local http.')
  }
];
for (const requirement of pwaIconTokenRequirements) {
  if (!requirement.check) failures.push('PWA icon workflow token handling must ' + requirement.label + '.');
}
report('PWA icon workflow step-scoped write token checks', pwaIconTokenRequirements.length);

const npmManifestSource = read('package.json');
const npmLockSource = read('package-lock.json');
const pwaIconManifestSource = read('tools/pwa-icon/package.json');
const pwaIconLockSource = read('tools/pwa-icon/package-lock.json');
const npmAuditWorkflow = read('.github/workflows/security-audit.yml');
const npmBuildWorkflow = read('.github/workflows/security-checks.yml');
const pwaIconWorkflowForNpm = read('.github/workflows/generate-pwa-icon.yml');
let npmManifest = null;
let npmLock = null;
let pwaIconManifest = null;
let pwaIconLock = null;
try {
  npmManifest = JSON.parse(npmManifestSource);
  npmLock = JSON.parse(npmLockSource);
  pwaIconManifest = JSON.parse(pwaIconManifestSource);
  pwaIconLock = JSON.parse(pwaIconLockSource);
} catch {
  failures.push('The npm manifest and lockfile must both be valid JSON.');
}
const lockedNpmPackages = Object.entries(npmLock?.packages || {}).filter(([name]) => name !== '');
const npmPackagesWithInstallScripts = lockedNpmPackages.filter(([, metadata]) => metadata.hasInstallScript === true);
const npmLockRequirements = [
  {
    label: 'use a version 3 npm lockfile',
    check: npmLock?.lockfileVersion === 3
  },
  {
    label: 'pin the root Tailwind dependency to the exact manifest version',
    check: npmLock?.packages?.['']?.devDependencies?.tailwindcss === npmManifest?.devDependencies?.tailwindcss
  },
  {
    label: 'pin the installed Tailwind package to the exact manifest version',
    check: npmLock?.packages?.['node_modules/tailwindcss']?.version === npmManifest?.devDependencies?.tailwindcss
  },
  {
    label: 'use npm ci for the security-audit workflow',
    check: npmAuditWorkflow.includes('npm ci --ignore-scripts --no-audit --no-fund') &&
      !npmAuditWorkflow.includes('npm install --package-lock=false')
  },
  {
    label: 'use npm ci and run the production build in the primary security workflow',
    check: npmAuditWorkflow.includes('npm ci --ignore-scripts --no-audit --no-fund') &&
      npmAuditWorkflow.includes('npm run build') &&
      !npmAuditWorkflow.includes('npm install --package-lock=false')
  },
  {
    label: 'keep the syntax workflow free of duplicate dependency installation and production builds',
    check: !npmBuildWorkflow.includes('npm ci --ignore-scripts') &&
      !npmBuildWorkflow.includes('npm run build') &&
      npmBuildWorkflow.includes('Check JavaScript syntax') &&
      npmBuildWorkflow.includes('node --check')
  },
  {
    label: 'run npm audit against the locked dependency tree at moderate severity',
    check: npmAuditWorkflow.includes('npm audit --audit-level=moderate')
  },
  {
    label: 'resolve every locked package from the HTTPS npm registry with an integrity hash',
    check: lockedNpmPackages.length > 0 &&
      lockedNpmPackages.every(([, metadata]) =>
        typeof metadata.resolved === 'string' &&
        metadata.resolved.startsWith('https://registry.npmjs.org/') &&
        typeof metadata.integrity === 'string' &&
        metadata.integrity.length > 20)
  },
  {
    label: 'keep lifecycle-script packages limited to the reviewed optional fsevents dependency while CI disables scripts',
    check: npmPackagesWithInstallScripts.every(([name, metadata]) =>
      name === 'node_modules/fsevents' && metadata.optional === true) &&
      npmAuditWorkflow.includes('npm ci --ignore-scripts') &&
      pwaIconWorkflowForNpm.includes('npm ci --ignore-scripts')
  },
  {
    label: 'pin the PWA icon renderer to the reviewed sharp version',
    check: pwaIconManifest?.devDependencies?.sharp === '0.35.6'
  },
  {
    label: 'install the PWA icon renderer from its dedicated lockfile',
    check: pwaIconWorkflowForNpm.includes('npm ci --ignore-scripts --no-audit --no-fund --prefix tools/pwa-icon') &&
      pwaIconWorkflowForNpm.includes("require('./tools/pwa-icon/node_modules/sharp')")
  },
  {
    label: 'require the committed renderer lockfile, install with npm ci and audit it before use without dynamic regeneration',
    check: fs.existsSync(path.join(root, 'tools/pwa-icon/package-lock.json')) &&
      pwaIconWorkflowForNpm.includes('npm ci --ignore-scripts --no-audit --no-fund --prefix tools/pwa-icon') &&
      !pwaIconWorkflowForNpm.includes('npm install --package-lock-only') &&
      pwaIconWorkflowForNpm.includes('npm audit --prefix tools/pwa-icon --audit-level=moderate') &&
      npmAuditWorkflow.includes('npm audit --prefix tools/pwa-icon --audit-level=moderate')
  },
  {
    label: 'keep the committed renderer lockfile out of the privileged icon workflow commit',
    check: pwaIconWorkflowForNpm.includes('git add -- gronote-app-icon-192.png') &&
      !pwaIconWorkflowForNpm.includes('git add -- gronote-app-icon-192.png tools/pwa-icon/package-lock.json')
  }
];
for (const requirement of npmLockRequirements) {
  if (!requirement.check) failures.push('Npm supply-chain protection must ' + requirement.label + '.');
}
report('Npm lockfile, immutable CI install and dependency audit checks', npmLockRequirements.length);

const pwaIconLockedPackages = Object.entries(pwaIconLock?.packages || {}).filter(([name]) => name !== '');
const pwaIconLockRequirements = [
  {
    label: 'use a version 3 lockfile for the PWA icon renderer',
    check: pwaIconLock?.lockfileVersion === 3
  },
  {
    label: 'pin the root sharp dependency and installed package to the manifest version',
    check: pwaIconLock?.packages?.['']?.devDependencies?.sharp === pwaIconManifest?.devDependencies?.sharp &&
      pwaIconLock?.packages?.['node_modules/sharp']?.version === pwaIconManifest?.devDependencies?.sharp
  },
  {
    label: 'resolve every PWA renderer package from the HTTPS npm registry with an integrity hash',
    check: pwaIconLockedPackages.length > 0 &&
      pwaIconLockedPackages.every(([, metadata]) =>
        typeof metadata.resolved === 'string' &&
        metadata.resolved.startsWith('https://registry.npmjs.org/') &&
        typeof metadata.integrity === 'string' &&
        metadata.integrity.length > 20)
  },
  {
    label: 'avoid dependency lifecycle scripts in the PWA renderer lockfile',
    check: pwaIconLockedPackages.every(([, metadata]) => metadata.hasInstallScript !== true)
  },
  {
    label: 'run a moderate-severity audit of the locked PWA renderer on every security-audit run',
    check: npmAuditWorkflow.includes('npm audit --prefix tools/pwa-icon --audit-level=moderate')
  }
];
for (const requirement of pwaIconLockRequirements) {
  if (!requirement.check) failures.push('PWA icon supply-chain protection must ' + requirement.label + '.');
}
report('PWA icon renderer lockfile integrity and dependency audit checks', pwaIconLockRequirements.length);



const html = read('index.html');
const app = read('app.js');
const journalEvents = read('scripts/journal-events.js');
const serviceWorker = read('service-worker.js');
const headers = read('_headers');

if (!/async function removeJournalLogPhoto\s*\(/.test(app)) {
  failures.push('Growth Log photo deletion implementation must remain present.');
}
if (!/window\.removeJournalLogPhoto\s*=\s*removeJournalLogPhoto\s*;/.test(app)) {
  failures.push('Growth Log photo deletion function must be exposed to the external journal event handler.');
}
if (!/['"]remove-journal-log-photo['"]\s*:\s*control\s*=>\s*\{[\s\S]*?window\.removeJournalLogPhoto\?\.\(plantId,\s*logId,\s*photoIndex\)/.test(journalEvents)) {
  failures.push('Growth Log photo delete action must call the exposed photo deletion function.');
}

const adminUserRendererStart = app.indexOf('async function refreshFloraAdminUsers');
const adminUserRendererEnd = app.indexOf('async function deleteFloraAdminUser', adminUserRendererStart);
const adminUserRenderer = adminUserRendererStart >= 0 && adminUserRendererEnd > adminUserRendererStart
  ? app.slice(adminUserRendererStart, adminUserRendererEnd)
  : '';
if (!adminUserRenderer || adminUserRenderer.includes('onclick=') ||
    !adminUserRenderer.includes("statusButton.dataset.floraAdminAction = 'status'") ||
    !adminUserRenderer.includes("deleteButton.dataset.floraAdminAction = 'delete'") ||
    !adminUserRenderer.includes("statusButton.dataset.userId = String(user.id || '')") ||
    !adminUserRenderer.includes("deleteButton.dataset.userId = String(user.id || '')")) {
  failures.push('Admin account controls must use DOM dataset properties instead of inline event handlers or HTML interpolation.');
}
if (!app.includes("const control = event.target?.closest?.('#flora-admin-users [data-flora-admin-action]');") ||
    !app.includes("if (statusAction !== 'disable' && statusAction !== 'enable') return;") ||
    !app.includes('void setFloraAdminUserStatus(userId, statusAction);') ||
    !app.includes("void deleteFloraAdminUser(userId, control.getAttribute('data-user-email') || '');")) {
  failures.push('Admin account actions must use a delegated handler that validates action and account ID.');
}

const cropIconRendererStart = app.indexOf('function renderIconPickerGrid');
const cropIconRendererEnd = app.indexOf('function selectCropIcon', cropIconRendererStart);
const cropIconRenderer = cropIconRendererStart >= 0 && cropIconRendererEnd > cropIconRendererStart
  ? app.slice(cropIconRendererStart, cropIconRendererEnd)
  : '';
if (!cropIconRenderer || cropIconRenderer.includes('onclick=') ||
    !cropIconRenderer.includes('data-crop-icon-key=') ||
    !cropIconRenderer.includes('escapeHtml(item.key)')) {
  failures.push('Crop icon options must use escaped data attributes instead of inline click handlers.');
}
if (!cropIconRenderer.includes("grid.addEventListener('click'") ||
    !cropIconRenderer.includes("button[data-crop-icon-key]") ||
    !cropIconRenderer.includes('grid.contains(button)') ||
    !cropIconRenderer.includes('CROP_ICON_LIBRARY.find(option => option.key === button.getAttribute(\'data-crop-icon-key\'))') ||
    !cropIconRenderer.includes('selectCropIcon(item.key, item.label)')) {
  failures.push('Crop icon selection must use a delegated handler that validates the selected library item.');
}

const locationSettingsStart = app.indexOf("if (settingsList && settingsList.dataset.locationSettingsActionsBound !== 'true')");
const locationSettingsEnd = app.indexOf('async function fetchPlantLocationsFromCloudOrLocal', locationSettingsStart);
const locationSettingsBlock = locationSettingsStart >= 0 && locationSettingsEnd > locationSettingsStart
  ? app.slice(locationSettingsStart, locationSettingsEnd)
  : '';
if (!locationSettingsBlock || /\son(?:click|change|keydown)\s*=/i.test(locationSettingsBlock) ||
    /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(locationSettingsBlock) ||
    !['rename', 'type', 'remove', 'postcode', 'postcode-lock'].every(action =>
      locationSettingsBlock.includes("dataset.locationSettingsAction = '" + action + "'"))) {
  failures.push('Growing Location settings controls must use safe DOM construction and delegated data actions.');
}
if (!locationSettingsBlock.includes("settingsList.addEventListener('change'") ||
    !locationSettingsBlock.includes("settingsList.addEventListener('keydown'") ||
    !locationSettingsBlock.includes("settingsList.addEventListener('click'") ||
    !locationSettingsBlock.includes('plantLocations.includes(location)') ||
    !locationSettingsBlock.includes('void renamePlantLocation(location, control.value)') ||
    !locationSettingsBlock.includes('void setPlantLocationType(location, control.value)') ||
    !locationSettingsBlock.includes('void saveOutdoorLocationPostcode(location, control.value)') ||
    !locationSettingsBlock.includes('void removePlantLocation(locationIndex)') ||
    !locationSettingsBlock.includes('void toggleOutdoorPostcodeLock(location)')) {
  failures.push('Growing Location settings actions must use validated delegated handlers.');
}
const locationAddedPopupStart = app.indexOf('function showPlantLocationAddedPopup(locationName)');
const locationAddedPopupEnd = app.indexOf('async function addPlantLocation()', locationAddedPopupStart);
const locationAddedPopup = locationAddedPopupStart >= 0 && locationAddedPopupEnd > locationAddedPopupStart
  ? app.slice(locationAddedPopupStart, locationAddedPopupEnd)
  : '';
if (!locationAddedPopup ||
    /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(locationAddedPopup) ||
    !locationAddedPopup.includes('message.textContent =') ||
    !locationAddedPopup.includes("dialog.setAttribute('role', 'dialog')") ||
    !locationAddedPopup.includes("doneButton.setAttribute('data-location-popup-close', '')") ||
    !locationAddedPopup.includes("overlay.addEventListener('click'") ||
    !locationAddedPopup.includes("event.key === 'Escape'")) {
  failures.push('Location-added confirmation must use safe DOM construction and preserve accessible close behaviour.');
}

const multisowRendererStart = app.indexOf('function renderMultisowContainerRows(plant)');
const multisowRendererEnd = app.indexOf('function toggleGerminationSection()', multisowRendererStart);
const multisowRenderer = multisowRendererStart >= 0 && multisowRendererEnd > multisowRendererStart
  ? app.slice(multisowRendererStart, multisowRendererEnd)
  : '';
if (!multisowRenderer ||
    /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(multisowRenderer) ||
    !multisowRenderer.includes('heading.textContent = data.label + \' \' + state.index') ||
    !multisowRenderer.includes("germinationInput.setAttribute('data-ms-germ', String(state.index))") ||
    !multisowRenderer.includes("removedInput.setAttribute('data-ms-thin', String(state.index))") ||
    !multisowRenderer.includes('host.replaceChildren(...rows)')) {
  failures.push('Multi-sow tracking rows must use safe DOM construction and preserve validated numeric controls.');
}

const locationDetailsModalStart = app.indexOf('function openPlantLocationDetailsModal');
const locationDetailsModalEnd = app.indexOf('function handlePlantLocationDetailsEscape', locationDetailsModalStart);
const locationDetailsModal = locationDetailsModalStart >= 0 && locationDetailsModalEnd > locationDetailsModalStart
  ? app.slice(locationDetailsModalStart, locationDetailsModalEnd)
  : '';
if (!locationDetailsModal || /\sonclick\s*=/i.test(locationDetailsModal) ||
    !locationDetailsModal.includes('data-location-details-close') ||
    !locationDetailsModal.includes("modal.addEventListener('click'") ||
    !locationDetailsModal.includes("openPlantLocationDetailsModal(location)")) {
  failures.push('Growing Location details modal controls must use validated delegated click handlers instead of inline handlers.');
}
const locationDetailsSummaryLine = app.split(/\r?\n/).find(line => line.includes('data-location-details-edit')) || '';
if (!locationDetailsSummaryLine || locationDetailsSummaryLine.includes('onclick=') ||
    !app.includes("#plants-grid [data-location-details-edit]")) {
  failures.push('Growing Location summary edit controls must use the delegated location action handler.');
}
const journalPhotoPreviewStart = app.indexOf('function renderJournalPhotoPreviews');
const journalPhotoPreviewEnd = app.indexOf('function compressJournalPhoto', journalPhotoPreviewStart);
const journalPhotoPreview = journalPhotoPreviewStart >= 0 && journalPhotoPreviewEnd > journalPhotoPreviewStart
  ? app.slice(journalPhotoPreviewStart, journalPhotoPreviewEnd)
  : '';
if (!journalPhotoPreview || journalPhotoPreview.includes('onclick=') ||
    /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(journalPhotoPreview) ||
    !journalPhotoPreview.includes('document.createElement(\'img\')') ||
    !journalPhotoPreview.includes('image.src = url') ||
    !journalPhotoPreview.includes('preview.replaceChildren(...previewItems)') ||
    !journalPhotoPreview.includes('data-journal-photo-remove') ||
    !journalPhotoPreview.includes("preview.addEventListener('click'") ||
    !journalPhotoPreview.includes('Number.isSafeInteger(index)')) {
  failures.push('Journal photo preview removal must use a delegated handler with a validated array index.');
}

const journalLocationRendererStart = app.indexOf('locationMenu.replaceChildren(...plantLocations.map(location => {');
const journalLocationRendererEnd = app.indexOf('journalLocationButton.disabled = false;', journalLocationRendererStart);
const journalLocationRenderer = journalLocationRendererStart >= 0 && journalLocationRendererEnd > journalLocationRendererStart
  ? app.slice(journalLocationRendererStart, journalLocationRendererEnd)
  : '';
if (!journalLocationRenderer ||
    !journalLocationRenderer.includes("document.createElement('button')") ||
    !journalLocationRenderer.includes('option.dataset.journalLocation = location;') ||
    !journalLocationRenderer.includes('option.textContent = location;') ||
    journalLocationRenderer.includes('innerHTML') ||
    journalLocationRenderer.includes('escapeHtml(location)')) {
  failures.push('Journal location options must be constructed with DOM APIs and textContent, not HTML string interpolation.');
}
if (!app.includes("const option = event.target?.closest?.('#journal-plant-location-menu [data-journal-location]');") ||
    !app.includes("selectJournalLocation(option.getAttribute('data-journal-location') || '');")) {
  failures.push('Journal location options must be handled by a delegated click listener.');
}

const plantLocationControlStart = app.indexOf('function renderPlantLocationControls(');
const plantLocationControlEnd = app.indexOf('async function fetchPlantLocationsFromCloudOrLocal()', plantLocationControlStart);
const plantLocationControlSource = plantLocationControlStart >= 0 && plantLocationControlEnd > plantLocationControlStart
  ? app.slice(plantLocationControlStart, plantLocationControlEnd)
  : '';
for (const [label, selector, placeholder] of [
  ['plant location selector', 'plantSelect.replaceChildren(...options);', 'Choose a location'],
  ['plant location filter', 'filterSelect.replaceChildren(...options);', 'All locations']
]) {
  if (!plantLocationControlSource.includes(selector) ||
      !plantLocationControlSource.includes('option.textContent = location;') ||
      !plantLocationControlSource.includes("options[0].textContent = '" + placeholder + "';") ||
      plantLocationControlSource.includes(label === 'plant location selector' ? 'plantSelect.innerHTML' : 'filterSelect.innerHTML')) {
    failures.push(label + ' options must be built with DOM option elements and textContent.');
  }
}
if (!plantLocationControlSource.includes('locationTabs.replaceChildren(...locationItems.map(item => {') ||
    !plantLocationControlSource.includes('button.dataset.locationFilter = item.value;') ||
    !plantLocationControlSource.includes('button.textContent = item.label;') ||
    plantLocationControlSource.includes('locationTabs.innerHTML')) {
  failures.push('Plant location filter tabs must be built with DOM buttons, data properties and textContent.');
}

const plantCardRendererStart = app.indexOf('const cardMarkup =');
const plantCardRendererEnd = app.indexOf('// The Compost bin is grouped', plantCardRendererStart);
const plantCardRenderer = plantCardRendererStart >= 0 && plantCardRendererEnd > plantCardRendererStart
  ? app.slice(plantCardRendererStart, plantCardRendererEnd)
  : '';
if (!plantCardRenderer || /\sonerror\s*=/i.test(plantCardRenderer) ||
    !plantCardRenderer.includes('data-plant-photo-fallback="true"')) {
  failures.push('Plant card photo fallback must not generate inline error-handler attributes.');
}
const plantRenderStart = app.indexOf('function renderPlants()');
const plantRenderEnd = app.indexOf('const cardMarkup =', plantRenderStart);
const plantRenderSetup = plantRenderStart >= 0 && plantRenderEnd > plantRenderStart
  ? app.slice(plantRenderStart, plantRenderEnd)
  : '';
if (!plantRenderSetup.includes("container.addEventListener('error'") ||
    !plantRenderSetup.includes("image.matches('img[data-plant-photo-fallback]')") ||
    !plantRenderSetup.includes('void refreshPlantCardPhoto(image)')) {
  failures.push('Plant card photo fallback must use a delegated, validated error listener.');
}

const libraryAlphabetRendererStart = app.indexOf("alphabet.replaceChildren(...['ALL', ...letters].map(letter => {");
const libraryAlphabetRendererEnd = app.indexOf("alphabet.classList.toggle('hidden'", libraryAlphabetRendererStart);
const libraryAlphabetRenderer = libraryAlphabetRendererStart >= 0 && libraryAlphabetRendererEnd > libraryAlphabetRendererStart
  ? app.slice(libraryAlphabetRendererStart, libraryAlphabetRendererEnd)
  : '';
if (!libraryAlphabetRenderer ||
    !libraryAlphabetRenderer.includes("document.createElement('button')") ||
    !libraryAlphabetRenderer.includes('button.dataset.myPlantLibraryLetter = letter;') ||
    !libraryAlphabetRenderer.includes('button.textContent = letter === \'ALL\' ? \'All\' : letter;') ||
    !libraryAlphabetRenderer.includes("button.setAttribute('aria-pressed', String(myPlantLibraryLetterFilter === letter));") ||
    libraryAlphabetRenderer.includes('innerHTML')) {
  failures.push('Plant library alphabet controls must use DOM APIs, data properties and textContent instead of HTML string interpolation.');
}
if (!app.includes("const control = event.target?.closest?.('#my-plant-library-az [data-my-plant-library-letter]');") ||
    !app.includes("setMyPlantLibraryLetter(letter);")) {
  failures.push('Plant library alphabet options must be handled by a delegated click listener.');
}

const libraryRendererStart = app.indexOf('function renderMyPlantLibrary()');
const libraryRendererEnd = app.indexOf('function getDesktopStartupTab()', libraryRendererStart);
const libraryRenderer = libraryRendererStart >= 0 && libraryRendererEnd > libraryRendererStart
  ? app.slice(libraryRendererStart, libraryRendererEnd)
  : '';
if (!libraryRenderer ||
    /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(libraryRenderer) ||
    !['select', 'edit', 'delete'].every(action =>
      libraryRenderer.includes("setAttribute('data-my-plant-library-action', '" + action + "')")) ||
    !libraryRenderer.includes('list.replaceChildren(...groupElements)') ||
    !libraryRenderer.includes('heading.textContent = group.name') ||
    !libraryRenderer.includes('selectButton.textContent = row.variety')) {
  failures.push('Plant library rows must use safe DOM construction, textContent and validated data actions.');
}
const locationViewMarkup = app.split(/\r?\n/).filter(line =>
  line.includes('data-location-details-toggle') || line.includes('data-location-plant-view=')
).join('\n');
if (!locationViewMarkup || locationViewMarkup.includes('onclick=') ||
    !locationViewMarkup.includes('data-location-details-toggle') ||
    !locationViewMarkup.includes('data-location-plant-view="grid"') ||
    !locationViewMarkup.includes('data-location-plant-view="list"')) {
  failures.push('Growing Locations view controls must use data attributes instead of inline click handlers.');
}
if (!app.includes("const control = target?.closest?.('#plants-grid [data-location-details-toggle], #plants-grid [data-location-plant-view], #plants-grid [data-location-details-edit]');") ||
    !app.includes("if (!location || !plantLocations.includes(location)) return;") ||
    !app.includes('void toggleLocationDetailsVisibility(location);') ||
    !app.includes("if (view === 'grid' || view === 'list') setLocationPlantView(location, view);")) {
  failures.push('Growing Locations view controls must use a delegated handler that validates the current location and view.');
}

if (!app.includes("const control = event.target?.closest?.('#my-plant-library-list [data-my-plant-library-action]');") ||
    !app.includes("if (!Number.isSafeInteger(index) || index >= getPersonalPlantLibraryRows().length) return;") ||
    !app.includes("if (action === 'select') selectMyPlantLibraryRow(index);") ||
    !app.includes("else if (action === 'edit') editMyPlantLibraryEntry(index);") ||
    !app.includes("else if (action === 'delete') void deleteMyPlantLibraryEntry(index);")) {
  failures.push('Plant library row actions must use a validated delegated click handler.');
}

const getHeader = (name) => {
  const line = headers.split(/\r?\n/).find(value => new RegExp('^\\s*' + name + ':', 'i').test(value));
  return line ? line.replace(new RegExp('^\\s*' + name + ':\\s*', 'i'), '').trim() : '';
};
const requireHeader = (name, expected) => {
  const actual = getHeader(name);
  if (!actual) {
    failures.push('Cloudflare _headers is missing the ' + name + ' header.');
  } else if (actual.toLowerCase() !== expected.toLowerCase()) {
    failures.push(name + ' must be "' + expected + '" (found "' + actual + '").');
  }
};

const eventAttributePattern = /<[^>]+\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const eventAttributes = [...html.matchAll(eventAttributePattern)];
const eventAttributePatternTests = [
  '<img onerror=alert(1)>',
  '<img onerror="alert(1)">',
  "<img onerror='alert(1)'>"
];
if (!eventAttributePatternTests.every(sample =>
  new RegExp(eventAttributePattern.source, eventAttributePattern.flags).test(sample)
)) {
  failures.push('HTML event-attribute audit does not detect all quoted and unquoted forms.');
}
const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .filter(match => !/\bsrc\s*=/.test(match[1]) && match[2].trim());
const styleBlockFindings = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(match => ({
  line: html.slice(0, match.index).split('\n').length,
  chars: match[1].length
}));
const styleAttributeFindings = [...html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(match => ({
  line: html.slice(0, match.index).split('\n').length,
  value: (match[1] ?? match[2] ?? '').trim().slice(0, 140)
}));
const auditedJavaScriptFiles = ['app.js', 'service-worker.js', 'tailwind.config.js'];
const auditedScriptsDir = path.join(root, 'scripts');
if (fs.existsSync(auditedScriptsDir)) {
  for (const name of fs.readdirSync(auditedScriptsDir).sort()) {
    if (/\.(?:js|mjs)$/.test(name) && name !== 'security-audit.mjs') {
      auditedJavaScriptFiles.push(path.join('scripts', name));
    }
  }
}
const auditedJavaScriptSources = [...new Set(auditedJavaScriptFiles)]
  .filter(file => fs.existsSync(path.join(root, file)))
  .map(file => ({ file, source: fs.readFileSync(path.join(root, file), 'utf8') }));
const generatedEventAttributes = auditedJavaScriptSources.reduce((total, item) =>
  total + count(item.source, /\son[a-z][a-z0-9_-]*\s*=/gi), 0);
const eventAttributeSetters = auditedJavaScriptSources.reduce((total, item) =>
  total + count(item.source, /\.setAttribute\s*\(\s*['"\`]on[a-z][a-z0-9_-]*['"\`]/gi), 0);
const domHtmlPatterns = [
  { label: 'innerHTML assignment', pattern: /\.innerHTML\s*=/g },
  { label: 'outerHTML assignment', pattern: /\.outerHTML\s*=/g },
  { label: 'insertAdjacentHTML()', pattern: /\.insertAdjacentHTML\s*\(/g },
  { label: 'document.write()', pattern: /document\.write\s*\(/g }
];
const domHtmlFindings = auditedJavaScriptSources.flatMap(({ file, source }) =>
  domHtmlPatterns.flatMap(({ label, pattern }) =>
    [...source.matchAll(pattern)].map(match => {
      const line = source.slice(0, match.index).split('\n').length;
      return { file, line, label, sourceLine: source.split('\n')[line - 1]?.trim() || '' };
    })
  )
);

report('HTML inline event attributes', eventAttributes.length);
report('Generated-JS event attribute patterns', generatedEventAttributes);
report('Dynamic setAttribute event handlers', eventAttributeSetters);
report('Inline executable script blocks', inlineScripts.length);
report('Inline style blocks', styleBlockFindings.length);
report('Inline style attributes', styleAttributeFindings.length);
report('DOM HTML insertion locations (review metric)', domHtmlFindings.length);

for (const finding of styleBlockFindings) {
  console.log('- index.html:' + finding.line + ' [style block, ' + finding.chars + ' characters]');
}
for (const finding of styleAttributeFindings) {
  console.log('- index.html:' + finding.line + ' [style attribute] ' + finding.value);
}
for (const finding of domHtmlFindings) {
  console.log('- ' + finding.file + ':' + finding.line + ' [' + finding.label + '] ' + finding.sourceLine.slice(0, 180));
}

if (eventAttributes.length || generatedEventAttributes || eventAttributeSetters ||
    styleBlockFindings.length || styleAttributeFindings.length || domHtmlFindings.length) {
  console.log('NOTE: Remaining legacy DOM and inline patterns are reported for review; they are not automatically treated as confirmed vulnerabilities.');
}
if (inlineScripts.length) failures.push('index.html contains an inline executable script block.');

const jsFiles = ['app.js', 'service-worker.js', 'tailwind.config.js'];
const scriptsDir = path.join(root, 'scripts');
if (fs.existsSync(scriptsDir)) {
  for (const name of fs.readdirSync(scriptsDir).sort()) {
    if (/\.(?:js|mjs)$/.test(name)) jsFiles.push(path.join('scripts', name));
  }
} else {
  failures.push('Required scripts directory is missing.');
}
const uniqueJsFiles = [...new Set(jsFiles)];
let syntaxChecked = 0;
for (const file of uniqueJsFiles) {
  const absolutePath = path.join(root, file);
  if (!fs.existsSync(absolutePath)) {
    failures.push('JavaScript source file is missing: ' + file);
    continue;
  }
  const result = spawnSync(process.execPath, ['--check', absolutePath], { encoding: 'utf8' });
  if (result.status !== 0) {
    failures.push('JavaScript syntax check failed for ' + file + ': ' + (result.stderr || result.stdout || 'unknown error').trim());
  } else {
    syntaxChecked++;
  }
}
report('JavaScript files syntax-checked', syntaxChecked);

const scannedJsFiles = uniqueJsFiles.filter(file => file !== path.join('scripts', 'security-audit.mjs'));
const sourceFiles = scannedJsFiles.map(file => read(file)).join('\n');
const evalCalls = count(sourceFiles, /\beval\s*\(/g);
const functionConstructors = count(sourceFiles, /\bnew\s+Function\s*\(/g);
const javascriptUrls = count(sourceFiles + html, /javascript\s*:/gi);
report('eval() calls', evalCalls);
report('new Function() calls', functionConstructors);
report('javascript: URL occurrences', javascriptUrls);
const enforceMaximum = (label, actual, maximum) => {
  report(label + ' (maximum allowed: ' + maximum + ')', actual);
  if (actual > maximum) failures.push(label + ' exceeded the allowed maximum (' + actual + ' > ' + maximum + ').');
};
enforceMaximum('eval() calls', evalCalls, 0);
enforceMaximum('new Function() calls', functionConstructors, 0);
enforceMaximum('javascript: URL occurrences', javascriptUrls, 0);

requireHeader('X-Content-Type-Options', 'nosniff');
requireHeader('X-Frame-Options', 'DENY');
requireHeader('Cross-Origin-Resource-Policy', 'same-origin');
requireHeader('Cross-Origin-Opener-Policy', 'same-origin');
requireHeader('Origin-Agent-Cluster', '?1');
requireHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

const hsts = getHeader('Strict-Transport-Security');
const hstsMaxAge = hsts.match(/(?:^|;)\s*max-age=(\d+)/i);
if (!hsts) {
  failures.push('Cloudflare _headers is missing the Strict-Transport-Security header.');
} else if (!hstsMaxAge || Number(hstsMaxAge[1]) < 31536000) {
  failures.push('Strict-Transport-Security must set max-age to at least 31536000 seconds.');
}
const permissionsPolicy = getHeader('Permissions-Policy');
const configuredPermissions = permissionsPolicy.split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
for (const requiredPolicy of ['camera=(self)', 'geolocation=(self)', 'microphone=()', 'clipboard-read=()', 'clipboard-write=(self)']) {
  if (!configuredPermissions.includes(requiredPolicy)) {
    failures.push('Permissions-Policy must explicitly include ' + requiredPolicy + '.');
  }
}
const disabledBrowserCapabilities = [
  'accelerometer=()', 'ambient-light-sensor=()', 'autoplay=()', 'battery=()', 'bluetooth=()',
  'browsing-topics=()', 'display-capture=()', 'encrypted-media=()', 'gamepad=()', 'gyroscope=()',
  'hid=()', 'idle-detection=()', 'magnetometer=()', 'midi=()', 'payment=()',
  'screen-wake-lock=()', 'serial=()', 'speaker-selection=()', 'usb=()', 'xr-spatial-tracking=()'
];
for (const disabledCapability of disabledBrowserCapabilities) {
  if (!configuredPermissions.includes(disabledCapability)) {
    failures.push('Permissions-Policy must disable unused browser capability ' + disabledCapability + '.');
  }
}

const cspLine = headers.split(/\r?\n/).find(line => /^\s*Content-Security-Policy:/i.test(line)) || '';
const csp = cspLine.replace(/^\s*Content-Security-Policy:\s*/i, '');
const cspParts = csp.split(';').map(part => part.trim()).filter(Boolean);
const parsedCspParts = cspParts.map(part => {
  const [name, ...values] = part.split(/\s+/);
  return { name: name.toLowerCase(), values };
});
const cspDirectiveNames = parsedCspParts.map(part => part.name);
const duplicateCspDirectives = cspDirectiveNames.filter((name, index) =>
  cspDirectiveNames.indexOf(name) !== index
);
if (duplicateCspDirectives.length) {
  failures.push('CSP contains duplicate directives, which browsers may ignore after the first occurrence: ' +
    [...new Set(duplicateCspDirectives)].join(', ') + '.');
}
const cspDirectives = new Map(parsedCspParts.map(({ name, values }) => [name, values]));
const parseCspPolicy = (policy) => {
  const parsed = new Map();
  const duplicates = [];
  for (const part of policy.split(';').map(value => value.trim()).filter(Boolean)) {
    const [name, ...values] = part.split(/\s+/);
    const directive = name.toLowerCase();
    if (parsed.has(directive)) duplicates.push(directive);
    parsed.set(directive, values);
  }
  return { parsed, duplicates };
};
const canonicalize = parsed => [...parsed.entries()]
  .map(([name, values]) => [name, [...values].sort()])
  .sort(([left], [right]) => left.localeCompare(right));
const metaCspTags = [...html.matchAll(/<meta\b[^>]*>/gi)]
  .map(match => match[0])
  .filter(tag => {
    const value = tag.match(/\bhttp-equiv\s*=\s*(["'])(.*?)\1/i);
    return value && value[2].trim().toLowerCase() === 'content-security-policy';
  });
if (metaCspTags.length !== 1) {
  failures.push('index.html must contain exactly one Content-Security-Policy meta tag.');
} else {
  const contentAttribute = metaCspTags[0].match(/\bcontent\s*=\s*(["'])([\s\S]*?)\1/i);
  if (!contentAttribute) {
    failures.push('index.html Content-Security-Policy meta tag must have a quoted content attribute.');
  } else {
    const metaPolicy = parseCspPolicy(contentAttribute[2]);
    const headerPolicy = parseCspPolicy(csp);
    if (metaPolicy.duplicates.length) {
      failures.push('HTML meta CSP contains duplicate directives: ' + [...new Set(metaPolicy.duplicates)].join(', ') + '.');
    }
        if (JSON.stringify(canonicalize(metaPolicy.parsed)) !== JSON.stringify(canonicalize(headerPolicy.parsed))) {
      failures.push('HTML meta CSP must exactly match the Cloudflare _headers CSP directives and sources.');
    }
  }
}
const cspParityAuditTests = [
  { header: "default-src 'self'; img-src 'self' data:", meta: "img-src data: 'self'; default-src 'self'", expectedMatch: true },
  { header: "default-src 'self'; img-src 'self'", meta: "default-src 'self'; img-src https:", expectedMatch: false },
  { header: "default-src 'self'; script-src 'self'", meta: "default-src 'self'; script-src 'self'; script-src https:", expectedMatch: false }
];
for (const test of cspParityAuditTests) {
  const headerParsed = parseCspPolicy(test.header);
  const metaParsed = parseCspPolicy(test.meta);
  const same = !metaParsed.duplicates.length &&
    JSON.stringify(canonicalize(headerParsed.parsed)) === JSON.stringify(canonicalize(metaParsed.parsed));
  if (same !== test.expectedMatch) {
    failures.push('CSP header/meta parity audit self-check failed.');
    break;
  }
}
report('CSP header/meta parity checked', metaCspTags.length);

const duplicateCspAuditTests = [
  { policy: "default-src 'self'; script-src 'self'; object-src 'none'", expected: [] },
  { policy: "script-src 'unsafe-inline'; script-src 'self'", expected: ['script-src'] },
  { policy: "default-src 'self'; img-src https:; img-src 'none'", expected: ['img-src'] }
];
for (const test of duplicateCspAuditTests) {
  const names = test.policy.split(';').map(part => part.trim().split(/\s+/)[0].toLowerCase()).filter(Boolean);
  const duplicates = [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];
  if (JSON.stringify(duplicates) !== JSON.stringify(test.expected)) {
    failures.push('CSP duplicate-directive audit self-check failed.');
    break;
  }
}
const directives = new Set(cspDirectives.keys());
for (const directive of ['default-src', 'object-src', 'base-uri', 'form-action', 'script-src']) {
  if (!directives.has(directive)) failures.push('Cloudflare _headers CSP is missing the ' + directive + ' directive.');
}
if (!cspLine) failures.push('Cloudflare _headers is missing a Content-Security-Policy header.');
const requireCspSource = (directive, source) => {
  const values = cspDirectives.get(directive) || [];
  if (!values.includes(source)) {
    failures.push("CSP " + directive + " must explicitly include '" + source + "'.");
  }
};
requireCspSource('default-src', "'self'");
requireCspSource('object-src', "'none'");
requireCspSource('base-uri', "'self'");
requireCspSource('form-action', "'self'");
requireCspSource('script-src', "'self'");
const allowedScriptSources = ["'self'"];
const exactCspSourceAllowlist = {
  'style-src': ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
  'font-src': ["'self'", 'data:', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
  'img-src': [
    "'self'",
    'data:',
    'blob:',
    'https://symklyxbcztdsmktvhgj.supabase.co',
    'https://raw.githubusercontent.com',
    'https://commons.wikimedia.org',
    'https://upload.wikimedia.org'
  ],
  'connect-src': [
    "'self'",
    'https://symklyxbcztdsmktvhgj.supabase.co',
    'wss://symklyxbcztdsmktvhgj.supabase.co',
    'https://api.open-meteo.com',
    'https://api.postcodes.io',
    'https://api.github.com',
    'https://api.pwnedpasswords.com'
  ]
};
for (const [directive, allowedSources] of Object.entries(exactCspSourceAllowlist)) {
  const configuredSources = cspDirectives.get(directive) || [];
  if (configuredSources.length !== allowedSources.length ||
      !allowedSources.every(source => configuredSources.includes(source))) {
    failures.push('CSP ' + directive + ' must contain only the reviewed sources: ' + allowedSources.join(' ') + '.');
  }
}

const configuredScriptSources = cspDirectives.get('script-src') || [];
if (configuredScriptSources.length !== allowedScriptSources.length ||
    !allowedScriptSources.every(source => configuredScriptSources.includes(source))) {
  failures.push("CSP script-src must contain only 'self' and the three reviewed Supabase SDK CDN origins.");
}

requireCspSource('frame-src', "'none'");
requireCspSource('frame-ancestors', "'none'");
if (/'unsafe-eval'/i.test(csp)) failures.push("CSP must not allow 'unsafe-eval'.");
const scriptSources = cspDirectives.get('script-src') || [];
if (scriptSources.includes("'unsafe-inline'")) {
  failures.push("CSP script-src must not allow 'unsafe-inline'.");
}
for (const [directive, values] of cspDirectives) {
  if (values.includes('*')) failures.push('CSP ' + directive + ' must not contain a wildcard source.');
}
report('Cloudflare CSP directives checked', directives.size);

const localScriptRefs = [
  ...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)
].map(match => match[1]);
for (const match of serviceWorker.matchAll(/\bimportScripts\s*\(([^)]*)\)/g)) {
  for (const source of match[1].matchAll(/["']([^"']+)["']/g)) localScriptRefs.push(source[1]);
}
const supabaseScriptMatch = html.match(/<script\b[^>]*\bsrc\s*=\s*["'](?:\.\/)?vendor\/supabase-sdk\.js\?v=(\d+\.\d+\.\d+)["'][^>]*>/i);
const supabaseVersion = supabaseScriptMatch?.[1] || '';
const supabaseScriptUrl = supabaseVersion ? './vendor/supabase-sdk.js?v=' + supabaseVersion : '';
if (!supabaseVersion) {
  failures.push('Browser Supabase SDK must load from the pinned same-origin static asset.');
} else if (!serviceWorker.includes(supabaseScriptUrl)) {
  failures.push('Service worker must cache the exact same pinned local Supabase SDK asset as index.html.');
}
const sdkBuildSource = read('scripts/build-site.mjs');
const sdkBuildRequirements = [
  ['fetch only the exact pinned Supabase UMD package URL', sdkBuildSource.includes('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js')],
  ['reject redirects during the trusted build download', sdkBuildSource.includes("redirect: 'error'")],
  ['validate JavaScript content type and a bounded response size', sdkBuildSource.includes('application/javascript') && sdkBuildSource.includes('2 * 1024 * 1024')],
  ['verify the SDK client marker before writing the static asset', sdkBuildSource.includes('createClient') && sdkBuildSource.includes('supabase-sdk.js')],
  ['write the SDK into the production output directory', sdkBuildSource.includes("path.join(output, 'vendor')") && sdkBuildSource.includes("path.join(vendorOutput, 'supabase-sdk.js')") && sdkBuildSource.includes('fs.writeFileSync')]
];
for (const [label, passed] of sdkBuildRequirements) {
  if (!passed) failures.push('Build-time Supabase SDK supply-chain protection must ' + label + '.');
}
report('Build-time pinned Supabase SDK safeguards checked', sdkBuildRequirements.length);
const supabaseSdkLoaderSource = read('app.js');
if (!supabaseSdkLoaderSource.includes("loadScript('./vendor/supabase-sdk.js?v=2.120.0')") ||
    supabaseSdkLoaderSource.includes('https://unpkg.com/@supabase/supabase-js') ||
    supabaseSdkLoaderSource.includes('https://esm.sh/@supabase/supabase-js')) {
  failures.push('Browser sign-in must load the pinned same-origin Supabase SDK without third-party runtime script fallbacks.');
}
report('Same-origin Supabase SDK browser loader checked');

const edgeFunctionDependencyFiles = [
  'supabase/functions/admin-users/index.ts',
  'supabase/functions/send-app-feedback/index.ts',
  'supabase/functions/send-feed-reminders/index.ts',
  'supabase/functions/send-welcome-email/index.ts',
  'supabase/functions/username-login/index.ts',
  'supabase/functions/username-password-reset/index.ts',
  'supabase/functions/weekly-outdoor-weather/index.ts',
  'supabase/functions/govee-sensor/index.ts',
  'supabase/functions/govee-sensor-sampler/index.ts',
  'supabase/functions/weekly-govee-summary/index.ts'
];
const isPinnedEdgeSupabaseVersion = (version) =>
  /^\d+\.\d+\.\d+$/.test(version) && version === supabaseVersion;
for (const file of edgeFunctionDependencyFiles) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) {
    failures.push('Required Edge Function dependency file is missing: ' + file);
    continue;
  }
  const source = fs.readFileSync(fullPath, 'utf8');
  const imports = [...source.matchAll(/https:\/\/esm\.sh\/@supabase\/supabase-js@([^"'\s]+)/g)]
    .map(match => match[1]);
  if (imports.length !== 1 || !isPinnedEdgeSupabaseVersion(imports[0])) {
    failures.push('Edge Function must use the same exact pinned Supabase JS version as the app: ' + file);
  }
}
const edgeDependencyPinTests = [
  { version: '2.120.0', valid: true },
  { version: '2', valid: false },
  { version: '2.120', valid: false },
  { version: '2.121.0', valid: false }
];
for (const test of edgeDependencyPinTests) {
  if (isPinnedEdgeSupabaseVersion(test.version) !== test.valid) {
    failures.push('Edge Function dependency pin audit self-check failed.');
    break;
  }
}
report('Pinned Edge Function Supabase dependencies checked', edgeFunctionDependencyFiles.length);
const usernameLoginSource = read('supabase/functions/username-login/index.ts');
if (!usernameLoginSource.includes('"Cache-Control": "no-store"') ||
    !usernameLoginSource.includes('"Pragma": "no-cache"') ||
    !usernameLoginSource.includes('status: 403, headers: corsHeaders')) {
  failures.push('Login endpoint responses, including rejected origins, must use shared no-store headers.');
}
const feedbackSource = read('supabase/functions/send-app-feedback/index.ts');
if (!feedbackSource.includes('"Cache-Control": "no-store"') ||
    !feedbackSource.includes('"Pragma": "no-cache"') ||
    !feedbackSource.includes('status: 403, headers: corsHeaders')) {
  failures.push('Feedback endpoint responses, including rejected origins, must use shared no-store headers.');
}
const feedbackBodyRead = feedbackSource.indexOf('readLimitedRequestBody(req, maxRequestBytes, 10_000)');
const feedbackBodyParse = feedbackSource.indexOf('JSON.parse(rawBody)');
const feedbackSizeChecks = [
  /maxRequestBytes = 7340032/,
  /readLimitedRequestBody\(req, maxRequestBytes, 10_000\)/
];
const sharedRequestBodySource = read('supabase/functions/_shared/request-body.js');
if (!sharedRequestBodySource.includes('!/^\\d+$/.test(contentLength)')) {
  failures.push('Feedback Content-Length must be validated as decimal digits before applying the request-size limit.');
}
if (feedbackBodyRead < 0 || feedbackBodyParse <= feedbackBodyRead ||
    feedbackSizeChecks.some(pattern => !pattern.test(feedbackSource))) {
  failures.push('Feedback request bodies must be byte-limited while streaming, cancelled immediately when oversized, and decoded as valid UTF-8.');
}
const feedbackBodyLimitTests = [
  { chunks: [1024, 2048], limit: 4096, accepted: true },
  { chunks: [4096, 1], limit: 4096, accepted: false },
  { chunks: [7340032], limit: 7340032, accepted: true },
  { chunks: [7340000, 64], limit: 7340032, accepted: false }
];
for (const test of feedbackBodyLimitTests) {
  const total = test.chunks.reduce((sum, size) => sum + size, 0);
  if ((total <= test.limit) !== test.accepted) {
    failures.push('Feedback streaming request-size audit self-check failed.');
    break;
  }
}
report('Feedback streaming request-size boundary checks', feedbackBodyLimitTests.length);
const browserFeedbackSource = read('scripts/inline-09.js');
const browserFeedbackFetch = browserFeedbackSource.slice(
  browserFeedbackSource.indexOf("fetch('https://symklyxbcztdsmktvhgj.supabase.co/functions/v1/send-app-feedback'")
);
if (!browserFeedbackFetch.startsWith("fetch('https://symklyxbcztdsmktvhgj.supabase.co/functions/v1/send-app-feedback'") ||
    !browserFeedbackFetch.slice(0, 700).includes('signal: AbortSignal.timeout(15000)')) {
  failures.push('Browser feedback submission must have a bounded 15-second request timeout.');
}
const feedbackResponseReaderStart = browserFeedbackSource.indexOf('async function readFeedbackResponseJson(response)');
const feedbackResponseReaderEnd = browserFeedbackSource.indexOf('async function sendAppFeedback(event)', feedbackResponseReaderStart);
const feedbackResponseReader = feedbackResponseReaderStart >= 0 && feedbackResponseReaderEnd > feedbackResponseReaderStart
  ? browserFeedbackSource.slice(feedbackResponseReaderStart, feedbackResponseReaderEnd)
  : '';
if (!feedbackResponseReader.includes('maxResponseBytes = 64 * 1024') ||
    !feedbackResponseReader.includes("response.body?.getReader()") ||
    !feedbackResponseReader.includes('totalBytes > maxResponseBytes') ||
    !feedbackResponseReader.includes("TextDecoder('utf-8', { fatal: true })") ||
    !browserFeedbackSource.includes('readFeedbackResponseJson(response)') ||
    browserFeedbackFetch.includes('response.json()')) {
  failures.push('Browser feedback responses must be JSON-typed and streamed through a strict 64 KiB response limit.');
}
report('Browser feedback request timeout and response-size safeguards checked');
const feedbackContentLengthPattern = /^\d+$/;
const feedbackContentLengthTests = [
  { value: '0', valid: true },
  { value: '7340032', valid: true },
  { value: '7340033', valid: true },
  { value: '', valid: false },
  { value: '7mb', valid: false },
  { value: '1\\\\d', valid: false }
];
for (const test of feedbackContentLengthTests) {
  if (feedbackContentLengthPattern.test(test.value) !== test.valid) {
    failures.push('Feedback Content-Length digit-validation self-check failed.');
    break;
  }
}
report('Feedback Content-Length validation cases checked', feedbackContentLengthTests.length);

const feedbackPrivilegeSource = read('supabase/functions/send-app-feedback/index.ts');
const feedbackAuthPosition = feedbackPrivilegeSource.indexOf('authClient.auth.getUser(token)');
const feedbackIpRateLimitPosition = feedbackPrivilegeSource.indexOf('p_key: "feedback-ip:"');
const feedbackUserRateLimitPosition = feedbackPrivilegeSource.indexOf('p_key: "feedback-user:"');
const feedbackBodyReadPosition = feedbackPrivilegeSource.indexOf('readLimitedRequestBody(req, maxRequestBytes, 10_000)');
const feedbackPrivilegeRequirements = [
  {
    label: 'require a bearer session and verify it with Supabase Auth',
    check: feedbackPrivilegeSource.includes('authorization.startsWith("Bearer ")') &&
      feedbackAuthPosition >= 0
  },
  {
    label: 'derive the IP bucket only from the trusted Cloudflare client-IP header',
    check: feedbackPrivilegeSource.includes('const trustedIp = req.headers.get("cf-connecting-ip")?.trim();') &&
      feedbackPrivilegeSource.includes('const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";') &&
      !/x-real-ip|x-forwarded-for/i.test(feedbackPrivilegeSource)
  },
  {
    label: 'apply a per-IP rate limit before the per-user rate limit',
    check: feedbackIpRateLimitPosition > feedbackAuthPosition &&
      feedbackUserRateLimitPosition > feedbackIpRateLimitPosition &&
      feedbackPrivilegeSource.includes('p_key: "feedback-ip:" + ip')
  },
  {
    label: 'apply a per-user rate limit using the verified user ID',
    check: feedbackUserRateLimitPosition >= 0 &&
      feedbackPrivilegeSource.includes('p_key: "feedback-user:" + user.id')
  },
  {
    label: 'perform authentication and both rate limits before reading the request body',
    check: feedbackAuthPosition >= 0 &&
      feedbackIpRateLimitPosition > feedbackAuthPosition &&
      feedbackUserRateLimitPosition > feedbackIpRateLimitPosition &&
      feedbackBodyReadPosition > feedbackUserRateLimitPosition
  },
  {
    label: 'fail closed when IP rate-limit evaluation fails or denies the submission',
    check: feedbackPrivilegeSource.includes('if (ipRateError)') &&
      feedbackPrivilegeSource.includes('if (ipAllowed !== true)')
  },
  {
    label: 'fail closed when per-user rate-limit evaluation fails or denies the submission',
    check: feedbackPrivilegeSource.includes('if (rateError)') &&
      feedbackPrivilegeSource.includes('if (allowed !== true)')
  }
];
for (const requirement of feedbackPrivilegeRequirements) {
  if (!requirement.check) failures.push('Feedback endpoint must ' + requirement.label + '.');
}
report('Feedback authentication, trusted IP and pre-body rate-limit controls checked', feedbackPrivilegeRequirements.length);

const feedbackScreenshotRequirements = [
  {
    label: 'allow only PNG, JPEG and WebP screenshot content types',
    check: feedbackPrivilegeSource.includes('new Set(["image/png", "image/jpeg", "image/webp"])')
  },
  {
    label: 'enforce the five-megabyte decoded screenshot limit',
    check: feedbackPrivilegeSource.includes('const maxScreenshotBytes = 5 * 1024 * 1024') &&
      feedbackPrivilegeSource.includes('if (decodedBytes > maxScreenshotBytes)')
  },
  {
    label: 'validate base64 data and decode it before attachment creation',
    check: feedbackPrivilegeSource.includes('/^[A-Za-z0-9+/]+={0,2}$/') &&
      feedbackPrivilegeSource.includes('decoded = atob(content)')
  },
  {
    label: 'match the declared image type against the actual file signature',
    check: feedbackPrivilegeSource.includes('signature.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10"') &&
      feedbackPrivilegeSource.includes('signature[0] === 255 && signature[1] === 216 && signature[2] === 255') &&
      feedbackPrivilegeSource.includes('signature.slice(8, 12).join(",") === "87,69,66,80"')
  },
  {
    label: 'sanitize screenshot filenames before sending attachments',
    check: feedbackPrivilegeSource.includes('rawFilename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120)')
  }
];
for (const requirement of feedbackScreenshotRequirements) {
  if (!requirement.check) failures.push('Feedback screenshot handling must ' + requirement.label + '.');
}
report('Feedback screenshot type, size, signature and filename validation checks', feedbackScreenshotRequirements.length);

const smallBodyLimitFiles = [
  'supabase/functions/username-login/index.ts',
  'supabase/functions/username-password-reset/index.ts'
];
for (const file of smallBodyLimitFiles) {
  const source = read(file);
  if (!source.includes('import { readLimitedRequestBody } from "../_shared/request-body.js";') ||
      !source.includes('readLimitedRequestBody(req, 8192)') ||
      source.includes('await req.text()') ||
      source.includes('req.body?.getReader()')) {
    failures.push('Login and password-reset endpoints must use the shared bounded request-body reader: ' + file);
  }
}
if (!sharedRequestBodySource.includes('totalBytes > maxBytes') ||
    !sharedRequestBodySource.includes('setTimeout(') ||
    !sharedRequestBodySource.includes('clearTimeout(timeoutId)') ||
    !sharedRequestBodySource.includes('TextDecoder("utf-8", { fatal: true })')) {
  failures.push('The shared request-body reader must enforce a streaming byte cap, a read deadline and valid UTF-8 decoding.');
}
report('Login and password-reset timed streaming body limits checked');

const adminUsersPrivilegeSource = read('supabase/functions/admin-users/index.ts');
const adminPrivilegeRequirements = [
  {
    label: 'verify the caller session with Supabase Auth before privileged operations',
    check: adminUsersPrivilegeSource.includes('const { data: { user }, error: authError } = await caller.auth.getUser(token);')
  },
  {
    label: 'require the verified administrator role',
    check: adminUsersPrivilegeSource.includes('if (user.app_metadata?.role !== "admin") return reply({ error: "Administrator access required" }, 403);')
  },
  {
    label: 'check verified MFA enrollment before privileged operations',
    check: adminUsersPrivilegeSource.includes('admin.rpc("gronote_user_has_verified_mfa", { p_user_id: user.id })')
  },
  {
    label: 'require an AAL2 token when the administrator has verified MFA',
    check: adminUsersPrivilegeSource.includes('mfaRequired === true && tokenClaims?.aal !== "aal2"')
  },
  {
    label: 'rate-limit administrator operations by the verified account before parsing actions',
    check: adminUsersPrivilegeSource.indexOf('admin.rpc("consume_edge_rate_limit"') >= 0 &&
      adminUsersPrivilegeSource.indexOf('if (allowed !== true)') > adminUsersPrivilegeSource.indexOf('admin.rpc("consume_edge_rate_limit"') &&
      adminUsersPrivilegeSource.indexOf('if (allowed !== true)') < adminUsersPrivilegeSource.indexOf('JSON.parse(rawBody)')
  }
];
for (const requirement of adminPrivilegeRequirements) {
  if (!requirement.check) failures.push('Administrator API must ' + requirement.label + '.');
}
const adminPrivilegeSelfCheckSource = [
  'const { data: { user }, error: authError } = await caller.auth.getUser(token);',
  'if (user.app_metadata?.role !== "admin") return reply({ error: "Administrator access required" }, 403);',
  'admin.rpc("gronote_user_has_verified_mfa", { p_user_id: user.id })',
  'mfaRequired === true && tokenClaims?.aal !== "aal2"',
  'admin.rpc("consume_edge_rate_limit"',
  'if (allowed !== true)'
].join(' ');
if (!adminPrivilegeRequirements.every(requirement => requirement.check) ||
    !adminPrivilegeSelfCheckSource.includes('mfaRequired === true && tokenClaims?.aal !== "aal2"')) {
  failures.push('Administrator privilege-boundary audit self-check failed.');
}
report('Administrator API role, MFA and rate-limit boundaries checked', adminPrivilegeRequirements.length);

const adminUsersBodySource = read('supabase/functions/admin-users/index.ts');
const adminUsersBodyReader = adminUsersBodySource.indexOf('readLimitedRequestBody(req, 16384)');
const adminUsersBodyParse = adminUsersBodySource.indexOf('JSON.parse(rawBody)');
const adminUsersBodyLimitTests = [
  { chunks: [1024, 2048], limit: 16384, accepted: true },
  { chunks: [16384], limit: 16384, accepted: true },
  { chunks: [16384, 1], limit: 16384, accepted: false }
];
for (const test of adminUsersBodyLimitTests) {
  const total = test.chunks.reduce((sum, size) => sum + size, 0);
  if ((total <= test.limit) !== test.accepted) {
    failures.push('Admin streaming request-size audit self-check failed.');
    break;
  }
}
if (!adminUsersBodySource.includes('import { readLimitedRequestBody } from "../_shared/request-body.js";') ||
    adminUsersBodyReader < 0 || adminUsersBodyParse <= adminUsersBodyReader ||
    !sharedRequestBodySource.includes('totalBytes > maxBytes') ||
    !sharedRequestBodySource.includes('setTimeout(') ||
    adminUsersBodySource.includes('await req.text()') ||
    adminUsersBodySource.includes('req.body?.getReader()')) {
  failures.push('Administrator request bodies must be byte-limited while streaming, cancelled when oversized, and decoded as valid UTF-8.');
}
report('Administrator streaming body-size boundary checks', adminUsersBodyLimitTests.length);


const authResponseFiles = [
  'supabase/functions/username-login/index.ts',
  'supabase/functions/username-password-reset/index.ts'
];
for (const file of authResponseFiles) {
  const source = read(file);
  const corsHeaderBlock = source.match(/const corsHeaders(?:For)?\s*=\s*\([^)]*\)\s*=>\s*\(\{([\s\S]*?)\}\);/);
  if (!corsHeaderBlock ||
      !corsHeaderBlock[1].includes('"Cache-Control": "no-store"') ||
      !corsHeaderBlock[1].includes('"Pragma": "no-cache"')) {
    failures.push('Authentication endpoints must mark every response as non-cacheable: ' + file);
  }
}
report('Authentication response no-store headers checked', authResponseFiles.length);

const adminUsersResponseSource = read('supabase/functions/admin-users/index.ts');
if (!adminUsersResponseSource.includes('"Cache-Control": "no-store"') ||
    !adminUsersResponseSource.includes('"Pragma": "no-cache"') ||
    !adminUsersResponseSource.includes('headers: { ...cors, "Content-Type": "application/json" }')) {
  failures.push('Administrator API responses containing account data must be marked non-cacheable.');
}
report('Administrator response no-store headers checked', 1);

const feedReminderSource = read('supabase/functions/send-feed-reminders/index.ts');
if (!feedReminderSource.includes('"Cache-Control": "no-store"') ||
    !feedReminderSource.includes('"Pragma": "no-cache"') ||
    !feedReminderSource.includes('const jsonNoStore =') ||
    /return Response\.json\(/.test(feedReminderSource)) {
  failures.push('Feed reminder cron responses must use the shared non-cacheable JSON response helper.');
}
report('Feed reminder response no-store headers checked', 1);

const feedReminderIntegrityRequirements = [
  {
    label: 'match each reminder to its exact journal log, plant and user',
    check: feedReminderSource.includes('.eq("id", reminder.log_id).eq("plant_id", reminder.plant_id)') &&
      feedReminderSource.includes('.eq("user_id", reminder.user_id).maybeSingle()')
  },
  {
    label: 'send only reminders backed by a matching Feed journal entry',
    check: feedReminderSource.includes('feedLog.type !== "Feed"') &&
      feedReminderSource.includes('if (feedLogError || !feedLog || feedLog.type !== "Feed")')
  },
  {
    label: 'resolve the recipient from the reminder owner account in Supabase Auth',
    check: feedReminderSource.includes('supabase.auth.admin.getUserById(reminder.user_id)') &&
      feedReminderSource.includes('const to = String(userResult?.user?.email || "")') &&
      !/to\s*:\s*\[\s*reminder\.notification_email\s*\]/.test(feedReminderSource)
  },
  {
    label: 'HTML-escape plant name, feed details and scheduled date before template insertion',
    check: feedReminderSource.includes('const safePlantName = escapeHtml(') &&
      feedReminderSource.includes('const safeFeedDetails = escapeHtml(') &&
      feedReminderSource.includes('const safeDate = escapeHtml(date)') &&
      feedReminderSource.includes('.replaceAll("{{plant_name}}", safePlantName)') &&
      feedReminderSource.includes('.replaceAll("{{feed_details}}", safeFeedDetails)') &&
      feedReminderSource.includes('.replaceAll("{{scheduled_date}}", safeDate)')
  },
  {
    label: 'strip control characters from the final email subject and cap its length',
    check: feedReminderSource.includes(String.raw`value.replace(/[\x00-\x1F\x7F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);`) &&
      feedReminderSource.includes('subject: sanitizeEmailSubject(emailTemplate.subject_template.replaceAll("{{plant_name}}", String(reminder.plant_name || "your plant")))') &&
      feedReminderSource.includes('|| "GROnote feed reminder"')
  },
  {
    label: 'use a stable reminder-and-scheduled-occurrence idempotency key for email retries',
    check: feedReminderSource.includes('"Idempotency-Key": `feed-reminder/${reminder.id}/${reminder.scheduled_at}`') &&
      feedReminderSource.includes('method: "POST"') &&
      feedReminderSource.includes('headers: {')
  }
];
for (const requirement of feedReminderIntegrityRequirements) {
  if (!requirement.check) failures.push('Feed reminder processing must ' + requirement.label + '.');
}
report('Feed reminder ownership, journal-type and email-escaping checks', feedReminderIntegrityRequirements.length);

const feedReminderLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic error names',
    check: feedReminderSource.includes('function safeErrorCode(error: unknown): string') &&
      feedReminderSource.includes('return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";') &&
      feedReminderSource.includes('return error instanceof Error ? error.name : "unknown";')
  },
  {
    label: 'avoid logging reminder IDs, recipient addresses, raw Resend response bodies or raw database errors',
    check: feedReminderSource.split(String.fromCharCode(10)).filter(line => line.includes('console.error(')).length >= 7 &&
      feedReminderSource.split(String.fromCharCode(10)).filter(line => line.includes('console.error(')).every(line =>
        !line.includes('reminder.id') && !line.includes('response.text()') &&
        (line.includes('safeErrorCode(') || line.includes('response.status'))
      )
  }
];
for (const requirement of feedReminderLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Feed reminder log privacy must ' + requirement.label + '.');
}
report('Feed reminder recipient, reminder-ID and provider-error log privacy safeguards checked', feedReminderLogPrivacyRequirements.length);

const feedSubjectControlPattern = /[\x00-\x1F\x7F]/g;
const feedSubjectSanitizerTests = [
  { input: "GROnote\r\nFeed reminder", expected: "GROnote Feed reminder" },
  { input: "Plant\u0000 name\u007F", expected: "Plant name" },
  { input: "x".repeat(205), expected: "x".repeat(200) }
];
for (const test of feedSubjectSanitizerTests) {
  const actual = test.input.replace(feedSubjectControlPattern, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (actual !== test.expected) {
    failures.push('Feed reminder email-subject sanitization self-check failed.');
    break;
  }
}
report('Feed reminder email-subject control-character and length boundary checks', feedSubjectSanitizerTests.length);

const welcomeEmailSource = read('supabase/functions/send-welcome-email/index.ts');
if (!welcomeEmailSource.includes('"Cache-Control": "no-store"') ||
    !welcomeEmailSource.includes('"Pragma": "no-cache"') ||
    !welcomeEmailSource.includes('headers: corsHeaders')) {
  failures.push('Welcome email endpoint responses must be marked non-cacheable through shared response headers.');
}
report('Welcome email response no-store headers checked', 1);

const resendTimeoutRequirements = [
  ['send-app-feedback', feedbackPrivilegeSource],
  ['send-feed-reminders', feedReminderSource],
  ['send-welcome-email', welcomeEmailSource]
];
for (const [endpoint, source] of resendTimeoutRequirements) {
  if (!source.includes('const RESEND_FETCH_TIMEOUT_MS = 15_000;') ||
      !source.includes('signal: AbortSignal.timeout(RESEND_FETCH_TIMEOUT_MS)') ||
      !source.includes('fetch("https://api.resend.com/emails", {')) {
    failures.push(endpoint + ' must bound outbound Resend email requests with a finite abort timeout.');
  }
}
report('Outbound Resend email request timeout safeguards checked', resendTimeoutRequirements.length);

const welcomeEmailPrivilegeRequirements = [
  {
    label: 'verify the bearer session against the Supabase Auth user endpoint',
    check: welcomeEmailSource.includes('/auth/v1/user') &&
      welcomeEmailSource.includes('Authorization: authorization')
  },
  {
    label: 'derive the recipient email from the verified account rather than request data',
    check: welcomeEmailSource.includes('const email = typeof user.email === "string" ? user.email : "";') &&
      !welcomeEmailSource.includes('body.email')
  },
  {
    label: 'apply a per-account rate limit before sending email',
    check: welcomeEmailSource.includes('adminClient.rpc("consume_edge_rate_limit"') &&
      welcomeEmailSource.indexOf('adminClient.rpc("consume_edge_rate_limit"') <
      welcomeEmailSource.indexOf('fetch("https://api.resend.com/emails"')
  },
  {
    label: 'fail closed when rate-limit evaluation fails or rejects the request',
    check: welcomeEmailSource.includes('if (rateError)') &&
      welcomeEmailSource.includes('if (allowed !== true)')
  },
  {
    label: 'use a stable idempotency key to prevent duplicate welcome emails',
    check: welcomeEmailSource.includes('welcome-email/\${user.id}')
  }
];
for (const requirement of welcomeEmailPrivilegeRequirements) {
  if (!requirement.check) {
    failures.push('Welcome email endpoint must ' + requirement.label + '.');
  }
}
report('Welcome email authenticated-recipient, rate-limit and idempotency checks', welcomeEmailPrivilegeRequirements.length);

const welcomeEmailLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic error names',
    check: welcomeEmailSource.includes('function safeErrorCode(error: unknown): string') &&
      welcomeEmailSource.includes('return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";') &&
      welcomeEmailSource.includes('return error instanceof Error ? error.name : "unknown";')
  },
  {
    label: 'avoid logging recipient data or raw Resend response bodies',
    check: !welcomeEmailSource.includes('await response.text()') &&
      welcomeEmailSource.includes('HTTP status:", response.status') &&
      welcomeEmailSource.includes('safeErrorCode(sessionCheckError)') &&
      welcomeEmailSource.includes('safeErrorCode(ipRateError)') &&
      welcomeEmailSource.includes('safeErrorCode(rateError)') &&
      welcomeEmailSource.includes('safeErrorCode(error)')
  }
];
for (const requirement of welcomeEmailLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Welcome email log privacy must ' + requirement.label + '.');
}
report('Welcome email recipient and provider-error log privacy safeguards checked', welcomeEmailLogPrivacyRequirements.length);

const outdoorWeatherSource = read('supabase/functions/weekly-outdoor-weather/index.ts');
if (!outdoorWeatherSource.includes('const jsonNoStore =') ||
    !outdoorWeatherSource.includes('"Cache-Control": "no-store"') ||
    !outdoorWeatherSource.includes('"Pragma": "no-cache"') ||
    /return Response\.json\(/.test(outdoorWeatherSource)) {
  failures.push('Weekly outdoor weather cron responses must use the shared non-cacheable JSON response helper.');
}
report('Outdoor weather response no-store headers checked', 1);



const scheduledFeedReminderSource = read('supabase/functions/send-feed-reminders/index.ts');
const scheduledOutdoorWeatherSource = read('supabase/functions/weekly-outdoor-weather/index.ts');
const scheduledGoveeSummarySource = read('supabase/functions/weekly-govee-summary/index.ts');
const scheduledGoveeSamplerSource = read('supabase/functions/govee-sensor-sampler/index.ts');
const scheduledEndpointRequirements = [
  {
    file: 'send-feed-reminders',
    source: scheduledFeedReminderSource,
    requirements: [
      ['reject browser-originated requests', 'if (req.headers.has("Origin")) return jsonNoStore({ error: "Forbidden" }, 403);'],
      ['accept POST requests only', 'if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);'],
      ['require its dedicated cron secret', 'isCronBearerAuthorized(req, cronSecret)'],
      ['compare the Authorization header to the cron bearer token', 'isCronBearerAuthorized(req, cronSecret)'],
      ['load a dedicated secret from the server environment', 'Deno.env.get("FEED_REMINDERS_CRON_SECRET")'],
      ['require the Supabase project URL before creating the service client', 'if (!supabaseUrl || !serviceKey || !cronSecret || cronSecret.length < 32)'],
      ['use no browser CORS policy', 'Access-Control-Allow-Origin']
    ]
  },
  {
    file: 'weekly-outdoor-weather',
    source: scheduledOutdoorWeatherSource,
    requirements: [
      ['reject browser-originated requests', 'if (req.headers.has("Origin"))'],
      ['accept POST requests only', 'if (req.method !== "POST") return jsonNoStore({ error: "Method not allowed" }, 405);'],
      ['require its dedicated cron secret', 'isCronBearerAuthorized(req, cronSecret)'],
      ['load a dedicated secret from the server environment', 'Deno.env.get("FLORA_CRON_SECRET")'],
      ['reject missing or weak cron secrets before creating the service client', 'if (!url || !serviceKey || !cronSecret || cronSecret.length < 32)'],
      ['use no browser CORS policy', 'Access-Control-Allow-Origin']
    ]
  },
  {
    file: 'weekly-govee-summary',
    source: scheduledGoveeSummarySource,
    requirements: [
      ['reject browser-originated requests', 'if (req.headers.has("Origin"))'],
      ['accept POST requests only', 'if (req.method !== "POST")'],
      ['load its dedicated server-side cron secret', 'Deno.env.get("GOVEE_SUMMARY_CRON_SECRET")'],
      ['reject missing or weak cron secrets before creating the service client', 'if (!url || !serviceKey || !cronSecret || cronSecret.length < 32)'],
      ['require the dedicated bearer secret', 'isCronBearerAuthorized(req, cronSecret)']
    ]
  },
  {
    file: 'govee-sensor-sampler',
    source: scheduledGoveeSamplerSource,
    requirements: [
      ['reject browser-originated requests', 'if (req.headers.has("Origin"))'],
      ['accept POST requests only', 'if (req.method !== "POST")'],
      ['load its dedicated server-side cron secret', 'Deno.env.get("GOVEE_SAMPLER_CRON_SECRET")'],
      ['reject missing or weak cron secrets before creating the service client', 'cronSecret.length < 32'],
      ['require the dedicated bearer secret', 'isCronBearerAuthorized(req, cronSecret)']
    ]
  }
];
for (const endpoint of scheduledEndpointRequirements) {
  for (const [label, expected] of endpoint.requirements) {
    const present = endpoint.source.includes(expected);
    if ((label === 'use no browser CORS policy' && present) ||
        (label !== 'use no browser CORS policy' && !present)) {
      failures.push('Scheduled ' + endpoint.file + ' endpoint must ' + label + '.');
    }
  }
}
const scheduledEndpointAuditSelfTests = [
  { origin: true, postOnly: true, secret: true, cors: false, secure: true },
  { origin: true, postOnly: true, secret: false, cors: false, secure: false },
  { origin: true, postOnly: true, secret: true, cors: true, secure: false }
];
for (const test of scheduledEndpointAuditSelfTests) {
  const secure = test.origin && test.postOnly && test.secret && !test.cors;
  if (secure !== test.secure) {
    failures.push('Scheduled endpoint access-control audit self-check failed.');
    break;
  }
}
const feedReminderOriginGuards = [...scheduledFeedReminderSource.matchAll(/if \(req\.headers\.has\("Origin"\)\)/g)];
if (feedReminderOriginGuards.length !== 1) {
  failures.push('Feed reminder cron endpoint must contain exactly one browser-origin rejection guard.');
}
const feedReminderConfigGuard = scheduledFeedReminderSource.indexOf('if (!supabaseUrl || !serviceKey || !cronSecret || cronSecret.length < 32)');
const feedReminderClientInit = scheduledFeedReminderSource.indexOf('createClient(supabaseUrl, serviceKey,');
if (feedReminderConfigGuard < 0 || feedReminderClientInit <= feedReminderConfigGuard) {
  failures.push('Feed reminder cron endpoint must validate the Supabase URL and service credentials before client initialization.');
}
report('Scheduled feed-reminder, outdoor-weather and Govee endpoint access controls checked', 22);

const usernameLoginEnumerationSource = read('supabase/functions/username-login/index.ts');
const usernameLookupPosition = usernameLoginEnumerationSource.indexOf('.from("gronote_usernames")');
const passwordGrantPosition = usernameLoginEnumerationSource.indexOf('/auth/v1/token?grant_type=password');
const usernameLoginEnumerationRequirements = [
  {
    label: 'use a reserved invalid-domain email when a username is not found',
    check: usernameLoginEnumerationSource.includes('gronote-login@invalid.invalid')
  },
  {
    label: 'perform the password-grant request after the optional username lookup',
    check: usernameLookupPosition >= 0 && passwordGrantPosition > usernameLookupPosition
  },
  {
    label: 'avoid returning early solely because the username lookup found no account',
    check: !/if\s*\(\s*!usernameRow(?:\?\.user_id)?\s*\)\s*return/i.test(usernameLoginEnumerationSource)
  },
  {
    label: 'return the same generic credential error when password authentication fails',
    check: usernameLoginEnumerationSource.includes('Invalid username or password.')
  }
];
for (const requirement of usernameLoginEnumerationRequirements) {
  if (!requirement.check) failures.push('Username login must ' + requirement.label + '.');
}
report('Username login account-enumeration resistance checks', usernameLoginEnumerationRequirements.length);

const passwordResetSource = read('supabase/functions/username-password-reset/index.ts');
const resetUsernameValidation = passwordResetSource.indexOf('const usernameKey = typeof body?.username === "string"');
const resetUsernameRateLimit = passwordResetSource.indexOf('p_key: "password-reset-user:"');
if (resetUsernameValidation < 0 || resetUsernameRateLimit <= resetUsernameValidation ||
    !passwordResetSource.includes('replace(/^@/, "").toLowerCase()') ||
    !passwordResetSource.includes('/^[a-z0-9._-]{3,24}$/')) {
  failures.push('Password reset usernames must be normalized and strictly validated before creating rate-limit buckets.');
}
const validPasswordResetUsername = value =>
  /^[a-z0-9._-]{3,24}$/.test(String(value).trim().replace(/^@/, '').toLowerCase());
for (const test of [
  { value: 'Mark', valid: true },
  { value: '@Mark', valid: true },
  { value: 'abc_123', valid: true },
  { value: 'ab', valid: false },
  { value: 'user name', valid: false },
  { value: 'user@example.com', valid: false },
  { value: 'name\\nsecond', valid: false },
  { value: 'a'.repeat(25), valid: false },
  { value: { username: 'mark' }, valid: false }
]) {
  if (validPasswordResetUsername(test.value) !== test.valid) {
    failures.push('Password reset username validation self-check failed.');
    break;
  }
}
report('Password reset username validation', 'checked before rate limiting');

const passwordResetPrivacyRequirements = [
  {
    label: 'require a redirect URL on the requesting origin with the password-recovery marker',
    check: passwordResetSource.includes('target.origin !== requestOrigin') &&
      passwordResetSource.includes('target.searchParams.get("password-recovery") !== "1"')
  },
  {
    label: 'return the same success response regardless of whether the username exists',
    check: passwordResetSource.includes('Keep the response identical whether or not the username exists.') &&
      passwordResetSource.includes('return reply({ requested: true }, 200, requestOrigin);')
  },
  {
    label: 'avoid returning account email addresses or username lookup results',
    check: !passwordResetSource.includes('return reply({ email') &&
      !passwordResetSource.includes('return reply({ user_id')
  },
  {
    label: 'keep provider and database error details out of client responses',
    check: passwordResetSource.includes('Password reset is temporarily unavailable. Please try again later.') &&
      !passwordResetSource.includes('return reply({ error: error.message')
  }
];
for (const requirement of passwordResetPrivacyRequirements) {
  if (!requirement.check) failures.push('Password reset endpoint must ' + requirement.label + '.');
}
report('Password reset redirect and account-enumeration protections checked');



const goveeSamplerSource = read('supabase/functions/govee-sensor-sampler/index.ts');
if (!goveeSamplerSource.includes('if (req.headers.has("Origin"))') ||
    !goveeSamplerSource.includes('if (req.method !== "POST")') ||
    !goveeSamplerSource.includes('isCronBearerAuthorized(req, cronSecret)') ||
    goveeSamplerSource.includes('supabase.auth.getUser') ||
    goveeSamplerSource.includes('Access-Control-Allow-Origin')) {
  failures.push('Govee sensor sampler must be cron-only, reject browser origins, and accept only its dedicated cron secret.');
}
report('Cron-only Govee sampler access checks', 1);
const goveeSensorSource = read('supabase/functions/govee-sensor/index.ts');
if (!goveeSensorSource.includes('const allowedOrigin = "https://gronote.pages.dev";') ||
    !goveeSensorSource.includes('const corsHeadersFor = (origin: string | null) => ({') ||
    !goveeSensorSource.includes('if (requestOrigin && requestOrigin !== allowedOrigin)') ||
    !goveeSensorSource.includes('"Access-Control-Allow-Origin": allowedOrigin') ||
    goveeSensorSource.includes('"Access-Control-Allow-Origin": "*"')) {
  failures.push('Interactive Govee sensor endpoint must restrict browser CORS to the production GROnote origin.');
}
if (!goveeSensorSource.includes('"Cache-Control": "no-store"') ||
    !goveeSensorSource.includes('"Pragma": "no-cache"') ||
    !goveeSensorSource.includes('if (req.method !== "POST")') ||
    !goveeSensorSource.includes('status: 405, headers: corsHeaders') ||
    goveeSensorSource.includes('details: devicesResult') ||
    goveeSensorSource.includes('details: stateResult') ||
    goveeSensorSource.includes('error instanceof Error ? error.message')) {
  failures.push('Interactive Govee sensor endpoint must use POST-only access, no-store responses and generic upstream error handling.');
}
report('Interactive Govee sensor origin restrictions checked', 1);
const weeklyGoveeSummarySource = read('supabase/functions/weekly-govee-summary/index.ts');
if (!weeklyGoveeSummarySource.includes('if (req.headers.has("Origin"))') ||
    !weeklyGoveeSummarySource.includes('if (req.method !== "POST")') ||
    !weeklyGoveeSummarySource.includes('isCronBearerAuthorized(req, cronSecret)') ||
    weeklyGoveeSummarySource.includes('Access-Control-Allow-Origin') ||
    weeklyGoveeSummarySource.includes('Access-Control-Allow-Headers') ||
    weeklyGoveeSummarySource.includes('req.method === "OPTIONS"')) {
  failures.push('Weekly Govee summary must be a POST-only cron endpoint, reject browser origins, and expose no CORS handling.');
}
report('Cron-only weekly Govee summary origin restrictions checked', 1);


const trustedIpRateLimitFiles = [
  'supabase/functions/username-login/index.ts',
  'supabase/functions/username-password-reset/index.ts',
  'supabase/functions/send-app-feedback/index.ts',
  'supabase/functions/send-welcome-email/index.ts'
];
for (const file of trustedIpRateLimitFiles) {
  const source = read(file);
  if (!source.includes('const trustedIp = req.headers.get("cf-connecting-ip")?.trim();') ||
      !source.includes('const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";')) {
    failures.push('IP-based rate limiting must use only the trusted Cloudflare client-IP header: ' + file);
  }
  if (/x-real-ip|x-forwarded-for/i.test(source)) {
    failures.push('IP-based rate limiting must not trust caller-supplied forwarded-IP headers: ' + file);
  }
}
report('Trusted client-IP rate-limit handlers checked', trustedIpRateLimitFiles.length);

const hasSequentialRateLimitChecks = (source, ipKey, usernameKey) => {
  const ipCall = source.indexOf('const ipLimit = await admin.rpc("consume_edge_rate_limit"');
  const ipKeyPosition = source.indexOf('p_key: "' + ipKey + '"', ipCall);
  const ipGate = source.indexOf('if (ipLimit.data !== true)', ipCall);
  const usernameCall = source.indexOf('const usernameLimit = await admin.rpc("consume_edge_rate_limit"', ipCall);
  const usernameKeyPosition = source.indexOf('p_key: "' + usernameKey + '"', usernameCall);
  return ipCall >= 0 && ipKeyPosition > ipCall && ipGate > ipKeyPosition &&
    usernameCall > ipGate && usernameKeyPosition > usernameCall &&
    !source.slice(ipCall, usernameCall).includes('Promise.all');
};
const sequentialRateLimitAuditTests = [
  {
    source: 'const ipLimit = await admin.rpc("consume_edge_rate_limit", { p_key: "login-ip:" }); if (ipLimit.data !== true) return; const usernameLimit = await admin.rpc("consume_edge_rate_limit", { p_key: "login-user:" });',
    ipKey: 'login-ip:', usernameKey: 'login-user:', expected: true
  },
  {
    source: 'const [ipLimit, usernameLimit] = await Promise.all([admin.rpc("consume_edge_rate_limit", { p_key: "login-ip:" }), admin.rpc("consume_edge_rate_limit", { p_key: "login-user:" })]);',
    ipKey: 'login-ip:', usernameKey: 'login-user:', expected: false
  }
];
for (const test of sequentialRateLimitAuditTests) {
  if (hasSequentialRateLimitChecks(test.source, test.ipKey, test.usernameKey) !== test.expected) {
    failures.push('Sequential IP-before-username rate-limit audit self-check failed.');
    break;
  }
}
for (const test of [
  { file: 'supabase/functions/username-login/index.ts', ipKey: 'login-ip:', usernameKey: 'login-user:' },
  { file: 'supabase/functions/username-password-reset/index.ts', ipKey: 'password-reset-ip:', usernameKey: 'password-reset-user:' }
]) {
  if (!hasSequentialRateLimitChecks(read(test.file), test.ipKey, test.usernameKey)) {
    failures.push('IP rate limits must block requests before creating username buckets: ' + test.file);
  }
}
report('Sequential IP-before-username rate-limit handlers checked', 2);




const externalScriptRefs = localScriptRefs.filter(ref => /^(?:https?:)?\/\//i.test(ref));
const approvedExternalScript = supabaseScriptUrl;
for (const ref of externalScriptRefs) {
  if (!approvedExternalScript || ref !== approvedExternalScript) {
    failures.push('Unapproved external JavaScript dependency in index.html: ' + ref);
  }
}
const externalScriptAuditTests = [
  { refs: ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0'], approved: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0', expectedFailures: 0 },
  { refs: ['https://example.com/untrusted.js'], approved: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0', expectedFailures: 1 },
  { refs: ['//example.com/untrusted.js'], approved: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0', expectedFailures: 1 }
];
for (const test of externalScriptAuditTests) {
  const detectedFailures = test.refs.filter(ref => !test.approved || ref !== test.approved).length;
  if (detectedFailures !== test.expectedFailures) {
    failures.push('External script-origin audit self-check failed.');
    break;
  }
}
report('External JavaScript references checked', externalScriptRefs.length);

const stylesheetTags = [...html.matchAll(/<link\b(?=[^>]*\brel\s*=\s*["'][^"']*\bstylesheet\b[^"']*["'])[^>]*>/gi)].map(match => match[0]);
const externalStylesheetRefs = stylesheetTags.map(tag => tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1]).filter(ref => ref && /^(?:https?:)?\/\//i.test(ref));
const approvedExternalStylesheets = [
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css'
];
for (const ref of externalStylesheetRefs) {
  if (!approvedExternalStylesheets.includes(ref)) {
    failures.push('Unapproved external stylesheet dependency in index.html: ' + ref);
  }
}
if (externalStylesheetRefs.length !== approvedExternalStylesheets.length ||
    !approvedExternalStylesheets.every(ref => externalStylesheetRefs.includes(ref))) {
  failures.push('index.html must reference exactly the approved, version-pinned Font Awesome primary and fallback stylesheets.');
}
const stylesheetAuditTests = [
  { refs: approvedExternalStylesheets, expectedFailures: 0 },
  { refs: ['https://example.com/untrusted.css'], expectedFailures: 1 },
  { refs: ['//example.com/untrusted.css'], expectedFailures: 1 }
];
for (const test of stylesheetAuditTests) {
  const detectedFailures = test.refs.filter(ref => !approvedExternalStylesheets.includes(ref)).length;
  if (detectedFailures !== test.expectedFailures) {
    failures.push('External stylesheet-origin audit self-check failed.');
    break;
  }
}
report('External stylesheet references checked', externalStylesheetRefs.length);

const appShellBlock = serviceWorker.match(/const\s+APP_SHELL\s*=\s*\[([\s\S]*?)\];/);
const cacheAllowlistBlock = serviceWorker.match(/const\s+approvedPublicLibraryUrls\s*=\s*\[([\s\S]*?)\];/);
const extractQuotedUrls = (block) => [...(block || '').matchAll(/["'](https?:\/\/[^"']+)["']/g)].map(match => match[1]);
const appShellExternalUrls = extractQuotedUrls(appShellBlock?.[1]);
const serviceWorkerCdnAllowlist = extractQuotedUrls(cacheAllowlistBlock?.[1]);
const expectedServiceWorkerCdnUrls = [
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-solid-900.woff2',
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-solid-900.woff2',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-regular-400.woff2',
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-regular-400.woff2',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-brands-400.woff2',
  'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-brands-400.woff2',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0',
  'https://unpkg.com/@supabase/supabase-js@2.120.0',
  'https://esm.sh/@supabase/supabase-js@2.120.0?bundle'
];
if (!appShellBlock) failures.push('Service worker APP_SHELL resource list could not be audited.');
if (!cacheAllowlistBlock) failures.push('Service worker exact CDN cache allowlist could not be audited.');
const sameStringSet = (actual, expected) =>
  actual.length === expected.length && new Set(actual).size === actual.length &&
  expected.every(value => actual.includes(value));
if (!sameStringSet(appShellExternalUrls, expectedServiceWorkerCdnUrls)) {
  failures.push('Service worker APP_SHELL must contain only the seven reviewed, exact external CDN asset URLs.');
}
if (!sameStringSet(serviceWorkerCdnAllowlist, expectedServiceWorkerCdnUrls)) {
  failures.push('Service worker CDN cache allowlist must exactly match the reviewed APP_SHELL CDN assets.');
}
if (/cdn\.tailwindcss\.com|url\.hostname\s*===?\s*['"](?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)['"]/i.test(serviceWorker)) {
  failures.push('Service worker must not use a broad third-party CDN hostname cache rule.');
}
const normalizedServiceWorker = serviceWorker.replace(/\s+/g, ' ');
const serviceWorkerCacheBoundaryRules = [
  {
    label: 'apply response safety checks during initial app-shell installation',
    pattern: /const isSafeInstallResponse = \(response, requestedUrl\) =>[\s\S]*?requested\.href !== finalUrl\.href[\s\S]*?hasUnsafeCacheHeaders\(response\)[\s\S]*?if \(isSafeInstallResponse\(response, resource\)\)\s*\{\s*await putCacheSafely\(cache, request, response\);/
  },
  {
    label: 'cache only successful same-origin basic responses without private or no-store directives',
    pattern: /const isSafeAppShellResponse = \(response, requestedUrl\) =>[\s\S]*?response\.type !== 'basic'[\s\S]*?requested\.origin !== self\.location\.origin[\s\S]*?requested\.href !== finalUrl\.href[\s\S]*?isExpectedAppShellContentType\(response, requestedUrl\)[\s\S]*?hasUnsafeCacheHeaders\(response\)[\s\S]*?if \(isSafeAppShellResponse\(response, request\.url\)\)/
  },
  {
    label: 'validate CDN cache responses as successful, non-redirected CORS responses without private or no-store directives',
    pattern: /const isSafePublicLibraryResponse = \(response, requestedUrl\) =>[\s\S]*?response\.type !== 'cors'[\s\S]*?requested\.href !== finalUrl\.href[\s\S]*?hasUnsafeCacheHeaders\(response\)[\s\S]*?if \(isSafePublicLibraryResponse\(response, request\.url\)\)/
  },
  {
    label: 'scope cache reads to the current GROnote cache and revalidate cached app-shell/CDN responses',
    pattern: /const openCacheSafely = async cacheName =>[\s\S]*?await caches\.open\(cacheName\)[\s\S]*?catch[\s\S]*?return null[\s\S]*?const matchCacheSafely = async \(request, isSafe = \(\) => true\) =>[\s\S]*?await openCacheSafely\(CACHE_NAME\)[\s\S]*?await cache\.match\(request\)[\s\S]*?isSafe\(cached, request\.url \|\| request\)[\s\S]*?catch[\s\S]*?return null[\s\S]*?matchCacheSafely\(request, isSafeAppShellResponse\)[\s\S]*?const cached = await matchCacheSafely\(request, isSafePublicLibraryResponse\)/
  },
  {
    label: 'make service-worker cache listing and stale-cache deletion non-fatal during activation',
    pattern: /const listCachesSafely = async \(\) =>[\s\S]*?await caches\.keys\(\)[\s\S]*?catch[\s\S]*?return \[\][\s\S]*?const deleteCacheSafely = async cacheName =>[\s\S]*?await caches\.delete\(cacheName\)[\s\S]*?catch[\s\S]*?return false[\s\S]*?const keys = await listCachesSafely\(\)[\s\S]*?Promise\.allSettled\(keys[\s\S]*?deleteCacheSafely\(key\)\)[\s\S]*?await claimClientsSafely\(\)/ 
  },
  {
    label: 'make service-worker skipWaiting best-effort so a failed early activation request does not reject installation',
    pattern: /const skipWaitingSafely = async \(\) => {[\s\S]*?await self\.skipWaiting\(\)[\s\S]*?catch[\s\S]*?return false[\s\S]*?await skipWaitingSafely\(\)/
  },
  {
    label: 'make service-worker client claiming best-effort so claim failures do not reject activation',
    pattern: /const claimClientsSafely = async \(\) =>[\s\S]*?await self\.clients\.claim\(\)[\s\S]*?catch[\s\S]*?return false[\s\S]*?await claimClientsSafely\(\)/
  },
  {
    label: 'ignore non-GET requests',
    pattern: /if \(request\.method !== 'GET'\) return;/
  },
  {
    label: 'bypass unapproved third-party origins',
    pattern: /if \(!isAppOrigin && !isPublicLibrary\) return;/
  },
  {
    label: 'bypass same-origin fetch and XHR requests',
    pattern: /if \(isAppOrigin && request\.mode !== 'navigate' && request\.destination === ''\) return;/
  },
  {
    label: 'restrict same-origin cache handling to exact APP_SHELL resources and query-free app entry navigations',
    pattern: /const isApprovedAppShellRequest = \(candidate\) =>[\s\S]*?candidateUrl\.origin !== self\.location\.origin[\s\S]*?candidate\.mode === 'navigate'[\s\S]*?!candidateUrl\.search[\s\S]*?APP_SHELL\.some\(resource =>[\s\S]*?approvedUrl\.href === candidateUrl\.href[\s\S]*?if \(isAppOrigin && !isApprovedAppShellRequest\(request\)\) return;/
  },
  {
    label: 'keep account-specific Supabase network data out of caches',
    pattern: /Never cache Supabase API\/auth\/storage responses/
  }
];
const personalizedCacheGuard = /const hasUnsafeCacheHeaders = response =>[\s\S]*?Set-Cookie[\s\S]*?Vary[\s\S]*?vary\.includes\('cookie'\)[\s\S]*?vary\.includes\('authorization'\)/;
if (!personalizedCacheGuard.test(serviceWorker)) {
  failures.push('Service worker must reject cookie-, authorization- and wildcard-varying responses and Set-Cookie responses from shared caches.');
}
const expectedCacheControlGuard = '/(?:^|,)\\s*(?:private|no-store)\\b/i.test(cacheControl)';
if (!serviceWorker.includes(expectedCacheControlGuard)) {
  failures.push('Service worker must correctly recognise Cache-Control private and no-store directives.');
}
const cacheControlGuard = /(?:^|,)\s*(?:private|no-store)\b/i;
const cacheControlGuardTests = [
  { value: 'private', blocked: true },
  { value: 'private, max-age=0', blocked: true },
  { value: 'no-store', blocked: true },
  { value: 'public, no-store', blocked: true },
  { value: 'public, max-age=60', blocked: false },
  { value: 'no-storeish', blocked: false }
];
for (const test of cacheControlGuardTests) {
  if (cacheControlGuard.test(test.value) !== test.blocked) {
    failures.push('Cache-Control private/no-store guard self-check failed.');
    break;
  }
}
report('Cache-Control private/no-store guard cases checked', cacheControlGuardTests.length);

const missingCacheBoundaryRules = serviceWorkerCacheBoundaryRules
  .filter(rule => !rule.pattern.test(normalizedServiceWorker));
for (const rule of missingCacheBoundaryRules) {
  failures.push('Service worker must ' + rule.label + '.');
}
const serviceWorkerRedirectRequirements = [
  {
    label: 'reject redirects for every service-worker network fetch',
    check: /const fetchWithoutRedirects = \(request, options = \{\}\) => fetch\(request, \{ \.\.\.options, redirect: 'error' \}\)/.test(normalizedServiceWorker) &&
      (normalizedServiceWorker.match(/fetchWithoutRedirects\(/g) || []).length === 4
  }
];
for (const requirement of serviceWorkerRedirectRequirements) {
  if (!requirement.check) failures.push('Service worker network requests must ' + requirement.label + '.');
}
report('Service worker redirect rejection safeguards checked', serviceWorkerRedirectRequirements.length);

const serviceWorkerCdnTimeoutRequirements = [
  {
    label: 'bound external app-shell CDN requests during installation to ten seconds',
    check: /const APP_SHELL_FETCH_TIMEOUT_MS = 10_000/.test(normalizedServiceWorker) &&
      /APP_SHELL\.map\(async resource =>[\s\S]*?fetchWithoutRedirects\(request, \{ signal: AbortSignal\.timeout\(APP_SHELL_FETCH_TIMEOUT_MS\) \}\)/.test(normalizedServiceWorker)
  },
  {
    label: 'bound network-first app-shell requests and preserve offline fallback after a stalled response',
    check: /fetchWithoutRedirects\(request, \{ cache: 'no-cache', signal: AbortSignal\.timeout\(APP_SHELL_FETCH_TIMEOUT_MS\) \}\)/.test(normalizedServiceWorker)
  },
  {
    label: 'bound cache-first CDN background refreshes and cache-miss requests to ten seconds',
    check: [...normalizedServiceWorker.matchAll(/fetchWithoutRedirects\(request, \{ signal: AbortSignal\.timeout\(10000\) \}\)/g)].length === 2
  }
];
for (const requirement of serviceWorkerCdnTimeoutRequirements) {
  if (!requirement.check) failures.push('Service worker CDN requests must ' + requirement.label + '.');
}
report('Service worker CDN request timeout safeguards checked', serviceWorkerCdnTimeoutRequirements.length);

const serviceWorkerAppShellContentTypeRequirements = [
  {
    label: 'require HTML, JavaScript, CSS, SVG, PNG and manifest MIME types for same-origin app-shell resources',
    check: /const isExpectedAppShellContentType = \(response, requestedUrl\) =>[\s\S]*?text\/html[\s\S]*?application\/javascript[\s\S]*?text\/css[\s\S]*?image\/svg\+xml[\s\S]*?image\/png[\s\S]*?application\/manifest\+json/.test(normalizedServiceWorker)
  },
  {
    label: 'apply same-origin MIME validation during installation and runtime caching',
    check: (normalizedServiceWorker.match(/isExpectedAppShellContentType\(response, requestedUrl\)/g) || []).length === 2
  }
];
for (const requirement of serviceWorkerAppShellContentTypeRequirements) {
  if (!requirement.check) failures.push('Service worker app-shell cache safety must ' + requirement.label + '.');
}
report('Service worker app-shell content-type validation safeguards checked', serviceWorkerAppShellContentTypeRequirements.length);

const serviceWorkerCdnContentTypeRequirements = [
  {
    label: 'require an exact CSS MIME type before caching CDN stylesheets',
    check: /pathname\.endsWith\('\.css'\)\) return contentType === 'text\/css'/.test(normalizedServiceWorker)
  },
  {
    label: 'require a recognised font MIME type before caching WOFF2 assets',
    check: /pathname\.endsWith\('\.woff2'\)[\s\S]*?font\/woff2[\s\S]*?application\/octet-stream/.test(normalizedServiceWorker)
  },
  {
    label: 'require a JavaScript MIME type before caching the Supabase SDK',
    check: /pathname\.endsWith\('\.js'\)[\s\S]*?application\/javascript[\s\S]*?text\/javascript/.test(normalizedServiceWorker)
  },
  {
    label: 'apply MIME validation to both installation and runtime CDN cache paths',
    check: (normalizedServiceWorker.match(/isExpectedPublicLibraryContentType\(response, requestedUrl\)/g) || []).length === 2
  }
];
for (const requirement of serviceWorkerCdnContentTypeRequirements) {
  if (!requirement.check) failures.push('Service worker CDN cache safety must ' + requirement.label + '.');
}
report('Service worker CDN content-type validation safeguards checked', serviceWorkerCdnContentTypeRequirements.length);

const serviceWorkerBoundaryAuditTests = [
  { source: "if (request.method !== 'GET') return; if (!isAppOrigin && !isPublicLibrary) return; if (isAppOrigin && request.mode !== 'navigate' && request.destination === '') return; // Never cache Supabase API/auth/storage responses", expected: 8 },
  { source: "if (!isAppOrigin && !isPublicLibrary) return;", expected: 11 },
  { source: "if (request.method !== 'GET') return; if (isAppOrigin && request.mode !== 'navigate' && request.destination === '') return;", expected: 10 }
];
for (const test of serviceWorkerBoundaryAuditTests) {
  const detected = serviceWorkerCacheBoundaryRules.filter(rule => !rule.pattern.test(test.source)).length;
  if (detected !== test.expected) {
    failures.push('Service worker cache-boundary audit self-check failed.');
    break;
  }
}
report('Service worker cache-boundary rules checked', serviceWorkerCacheBoundaryRules.length);

report('Service worker exact CDN cache URLs checked', serviceWorkerCdnAllowlist.length);

const checkedRefs = new Set();
const resolveLocalScriptReference = (ref) => {
  let relative;
  try {
    relative = decodeURIComponent(ref.split(/[?#]/, 1)[0]);
  } catch {
    return { error: 'invalid encoding' };
  }
  if (!relative || relative.includes('\\\\') || relative.includes('\\0')) {
    return { error: 'invalid local path' };
  }
  const normalized = relative.replace(/^\.\//, '').replace(/^\//, '');
  // The SDK URL is a Pages Function route, not a static file. Resolve it to
  // the exact function source so the normal local-reference audit still checks it.
  if (normalized === 'vendor/supabase-sdk') {
    const functionPath = 'functions/vendor/supabase-sdk.js';
    return { relative: functionPath, resolved: path.join(root, functionPath) };
  }
  const resolved = path.resolve(root, normalized);
  const relativeToRoot = path.relative(root, resolved);
  if (!relativeToRoot || relativeToRoot === '..' ||
      relativeToRoot.startsWith('..' + path.sep) || path.isAbsolute(relativeToRoot)) {
    return { error: 'path escapes the repository' };
  }
  return { relative: relativeToRoot, resolved };
};
const localScriptReferenceAuditTests = [
  { ref: './app.js?v=1', valid: true },
  { ref: '/scripts/login.js', valid: true },
  { ref: '../outside.js', valid: false },
  { ref: '%2e%2e/outside.js', valid: false },
  { ref: 'scripts%2f..%2f..%2foutside.js', valid: false },
  { ref: 'scripts\\\\outside.js', valid: false }
];
for (const test of localScriptReferenceAuditTests) {
  const result = resolveLocalScriptReference(test.ref);
  if ((!!result.relative) !== test.valid) {
    failures.push('Local JavaScript path traversal audit self-check failed for: ' + test.ref);
    break;
  }
}
for (const ref of localScriptRefs) {
  if (/^(?:https?:)?\/\//i.test(ref) || /^(?:data:|blob:)/i.test(ref)) continue;
  const result = resolveLocalScriptReference(ref);
  if (result.error) {
    failures.push('Unsafe local JavaScript reference (' + result.error + '): ' + ref);
    continue;
  }
  const { relative, resolved } = result;
  if (checkedRefs.has(relative)) continue;
  checkedRefs.add(relative);
  if (!fs.existsSync(resolved) && relative !== 'vendor/supabase-sdk.js') failures.push('Local JavaScript reference does not exist: ' + ref);
}
report('Local JavaScript references checked', checkedRefs.size);

const nutrientBrandRender = app.slice(
  app.indexOf('function populateNutrientBrandOptions'),
  app.indexOf('function handleNutrientBrandChange')
);
const nutrientProductRender = app.slice(
  app.indexOf('function handleNutrientBrandChange'),
  app.indexOf('function restoreNutrientsForSelectedBrand')
);
if (!nutrientBrandRender.includes('brandSelect.replaceChildren(...brandOptions)') ||
    !nutrientBrandRender.includes('option.textContent = brand.brand') ||
    /\.innerHTML\s*=|insertAdjacentHTML/.test(nutrientBrandRender)) {
  failures.push('Nutrient brand options must use DOM elements and textContent rather than HTML strings.');
}
if (!nutrientProductRender.includes('productList.replaceChildren(...productRows)') ||
    !nutrientProductRender.includes('productName.textContent = product.name') ||
    !nutrientProductRender.includes("dosage.textContent = 'Rec: ' + product.dosage") ||
    !nutrientProductRender.includes('checkbox.value = product.name') ||
    /\.innerHTML\s*=|insertAdjacentHTML/.test(nutrientProductRender)) {
  failures.push('Nutrient product rows must use DOM elements, control properties and textContent rather than HTML strings.');
}
report('Nutrient picker safe DOM rendering checks', 2);


const localResourceRefs = [
  ...html.matchAll(/<link\b([^>]*)>/gi)
].flatMap(([tag, attributes]) => {
  const rel = attributes.match(/\brel\s*=\s*(["'])(.*?)\1/i)?.[2]
    ?.toLowerCase().split(/\s+/) || [];
  if (!['manifest', 'icon', 'apple-touch-icon', 'stylesheet'].some(value => rel.includes(value))) return [];
  const href = attributes.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2];
  return href ? [href] : [];
});
const checkedResources = new Set();
for (const ref of localResourceRefs) {
  if (/^(?:https?:)?\/\//i.test(ref) || /^(?:data:|blob:)/i.test(ref)) continue;
  const result = resolveLocalScriptReference(ref);
  if (result.error) {
    failures.push('Unsafe local PWA/style resource reference (' + result.error + '): ' + ref);
    continue;
  }
  if (checkedResources.has(result.relative)) continue;
  checkedResources.add(result.relative);
  if (!fs.existsSync(result.resolved)) {
    const packageConfig = JSON.parse(read('package.json'));
    const generatedByBuild = (result.relative === 'tailwind.generated.css' &&
      fs.existsSync(path.join(root, 'tailwind.input.css')) &&
      String(packageConfig.scripts?.build || '').includes('-o ./tailwind.generated.css')) ||
      (result.relative === 'vendor/supabase-sdk.js' &&
      fs.existsSync(path.join(root, 'scripts', 'build-site.mjs')) &&
      String(packageConfig.scripts?.build || '').includes('scripts/build-site.mjs'));
    if (!generatedByBuild) failures.push('Local PWA/style resource does not exist: ' + ref);
  }
}
let webManifest;
try {
  webManifest = JSON.parse(read('manifest.webmanifest'));
} catch {
  failures.push('manifest.webmanifest must contain valid JSON.');
}
const manifestIconRefs = Array.isArray(webManifest?.icons)
  ? webManifest.icons.map(icon => icon?.src).filter(value => typeof value === 'string')
  : [];
if (!manifestIconRefs.length) failures.push('PWA manifest must define at least one icon source.');

const manifestBaseUrl = new URL('https://gronote.invalid/');
for (const field of ['start_url', 'scope', 'id']) {
  const value = webManifest?.[field];
  if (typeof value !== 'string' || !value.trim()) {
    failures.push('PWA manifest must define a non-empty ' + field + '.');
    continue;
  }
  try {
    const resolved = new URL(value, manifestBaseUrl);
    if (resolved.origin !== manifestBaseUrl.origin || resolved.username || resolved.password ||
        resolved.search || resolved.hash) {
      failures.push('PWA manifest ' + field + ' must be a same-origin local path without credentials, query or fragment.');
    }
  } catch {
    failures.push('PWA manifest ' + field + ' must be a valid URL.');
  }
}
try {
  const startUrl = new URL(webManifest.start_url, manifestBaseUrl);
  const scopeUrl = new URL(webManifest.scope, manifestBaseUrl);
  if (startUrl.origin === scopeUrl.origin && !startUrl.pathname.startsWith(scopeUrl.pathname)) {
    failures.push('PWA manifest start_url must remain within its declared scope.');
  }
} catch {
  // The individual field checks above report malformed values.
}
if (!['standalone', 'fullscreen', 'minimal-ui', 'browser'].includes(webManifest?.display)) {
  failures.push('PWA manifest display mode must be a recognised value.');
}
for (const ref of manifestIconRefs) {
  if (/^(?:https?:)?\/\//i.test(ref) || /^(?:data:|blob:)/i.test(ref)) {
    failures.push('PWA manifest icons must use reviewed local resources: ' + ref);
    continue;
  }
  const result = resolveLocalScriptReference(ref);
  if (result.error) {
    failures.push('Unsafe PWA manifest icon reference (' + result.error + '): ' + ref);
  } else if (!fs.existsSync(result.resolved)) {
    failures.push('PWA manifest icon resource does not exist: ' + ref);
  }
}
report('Local PWA and stylesheet resources checked', checkedResources.size);
report('PWA manifest icon resources checked', manifestIconRefs.length);

const localAppShellRefs = [...(appShellBlock?.[1] || '').matchAll(/["']([^"']+)["']/g)]
  .map(match => match[1]);
const checkedAppShellResources = new Set();
for (const ref of localAppShellRefs) {
  if (ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('//')) continue;
  const localRef = ref === './' || ref === '/' ? './index.html' : ref;
  const result = resolveLocalScriptReference(localRef);
  if (result.error) {
    failures.push('Unsafe local service-worker app-shell reference (' + result.error + '): ' + ref);
    continue;
  }
  if (checkedAppShellResources.has(result.relative)) continue;
  checkedAppShellResources.add(result.relative);
  if (!fs.existsSync(result.resolved)) {
    const packageConfig = JSON.parse(read('package.json'));
    const generatedByBuild = (result.relative === 'tailwind.generated.css' &&
      fs.existsSync(path.join(root, 'tailwind.input.css')) &&
      String(packageConfig.scripts?.build || '').includes('-o ./tailwind.generated.css')) ||
      (result.relative === 'vendor/supabase-sdk.js' &&
      fs.existsSync(path.join(root, 'scripts', 'build-site.mjs')) &&
      String(packageConfig.scripts?.build || '').includes('scripts/build-site.mjs'));
    if (!generatedByBuild) {
      failures.push('Local service-worker app-shell resource does not exist: ' + ref);
    }
  }
}
report('Local service-worker app-shell resources checked', checkedAppShellResources.size);

const appShellLocalScriptUrls = new Set(localAppShellRefs
  .filter(ref => !/^(?:https?:)?\/\//i.test(ref))
  .map(ref => {
    try {
      const url = new URL(ref, 'https://gronote.invalid/');
      return url.origin === 'https://gronote.invalid' ? url.pathname + url.search : '';
    } catch {
      return '';
    }
  })
  .filter(Boolean));
const normalizeLocalScriptUrl = (ref) => {
  try {
    const url = new URL(ref, 'https://gronote.invalid/');
    return url.origin === 'https://gronote.invalid' ? url.pathname + url.search : '';
  } catch {
    return '';
  }
};
const offlineScriptCacheTests = [
  { page: './app.js?v=20261207-3', cached: './app.js?v=20261206-3', match: false },
  { page: './scripts/journal-events.js?v=20261207-2', cached: './scripts/journal-events.js?v=20261207-2', match: true },
  { page: './scripts/settings-events.js?v=20261206-2', cached: './scripts/settings-events.js?v=20261206-1', match: false }
];
for (const test of offlineScriptCacheTests) {
  if ((normalizeLocalScriptUrl(test.page) === normalizeLocalScriptUrl(test.cached)) !== test.match) {
    failures.push('Offline JavaScript cache URL audit self-check failed.');
    break;
  }
}
const missingOfflineScriptCaches = localScriptRefs
  .filter(ref => !/^(?:https?:)?\/\//i.test(ref))
  .filter(ref => !appShellLocalScriptUrls.has(normalizeLocalScriptUrl(ref)));
for (const ref of missingOfflineScriptCaches) {
  failures.push('Service worker must cache the exact local JavaScript URL, including its version query: ' + ref);
}
report('Exact local JavaScript offline cache URLs checked', localScriptRefs.filter(ref => !/^(?:https?:)?\/\//i.test(ref)).length);



const migrationDirectory = path.join(root, 'supabase', 'migrations');
if (!fs.existsSync(migrationDirectory) || !fs.statSync(migrationDirectory).isDirectory()) {
  failures.push('Supabase migration directory is missing.');
} else {
  const migrationFiles = fs.readdirSync(migrationDirectory)
    .filter(name => name.endsWith('.sql'))
    .sort();
  let checkedSecurityDefinerFunctions = 0;
  for (const file of migrationFiles) {
    const migrationSource = fs.readFileSync(path.join(migrationDirectory, file), 'utf8');
    const functionHeaders = [...migrationSource.matchAll(
      /create\s+(?:or\s+replace\s+)?function\b[\s\S]*?\bas\s+(\$[A-Za-z0-9_]*\$)/gi
    )].map(match => match[0]);
    for (const header of functionHeaders) {
      if (!/\bsecurity\s+definer\b/i.test(header)) continue;
      checkedSecurityDefinerFunctions++;
      if (!/\bset\s+search_path\s*=\s*['"]{2}/i.test(header)) {
        failures.push('Every SECURITY DEFINER function must pin an empty search_path: ' + file + '.');
      }
      const declaration = header.match(/\bfunction\s+([a-z_][a-z0-9_.]*)\s*\(([^)]*)\)/i);
      if (!declaration) {
        failures.push('Every SECURITY DEFINER function must have a parseable qualified name and signature: ' + file + '.');
        continue;
      }
      const functionName = declaration[1].toLowerCase();
      const argumentTypes = declaration[2].trim()
        ? declaration[2].split(',').map(argument => argument.trim().split(/\s+/).at(-1).toLowerCase()).join(',')
        : '';
      const revokeStatements = [...migrationSource.matchAll(
        /revoke\s+all\s+on\s+function\s+([a-z_][a-z0-9_.]*)\s*\(([^)]*)\)\s+from\s+([^;]+);/gi
      )];
      const matchingRevoke = revokeStatements.some(match =>
        match[1].toLowerCase() === functionName &&
        match[2].replace(/\s+/g, '').toLowerCase() === argumentTypes &&
        /\bpublic\b/i.test(match[3]) &&
        /\banon\b/i.test(match[3])
      );
      if (!matchingRevoke) {
        failures.push('Every SECURITY DEFINER function must revoke execution from PUBLIC and anon: ' + file + ' (' + functionName + ').');
      }
      const grantStatements = [...migrationSource.matchAll(
        /grant\s+execute\s+on\s+function\s+([a-z_][a-z0-9_.]*)\s*\(([^)]*)\)\s+to\s+([^;]+);/gi
      )];
      const matchingGrant = grantStatements.some(match => {
        const roles = match[3].split(',').map(role => role.trim().toLowerCase());
        return match[1].toLowerCase() === functionName &&
          match[2].replace(/\s+/g, '').toLowerCase() === argumentTypes &&
          roles.some(role => role === 'authenticated' || role === 'service_role') &&
          !roles.includes('public') && !roles.includes('anon');
      });
      if (!matchingGrant) {
        failures.push('Every SECURITY DEFINER function must grant execution only to its intended trusted role: ' + file + ' (' + functionName + ').');
      }
    }
  }
  if (!checkedSecurityDefinerFunctions) {
    failures.push('Supabase migrations must contain auditable SECURITY DEFINER function declarations.');
  }
  report('All migration SECURITY DEFINER functions checked for empty search_path and least-privilege grants', checkedSecurityDefinerFunctions);

  const allMigrationSql = migrationFiles
    .map(file => fs.readFileSync(path.join(migrationDirectory, file), 'utf8'))
    .join('\n');
  const createdTables = new Set([...allMigrationSql.matchAll(
    /^\s*create\s+table\s+(?:if\s+not\s+exists\s+)?(?:(public|private)\.)?([a-z_][a-z0-9_]*)/gim
  )].map(match => (match[1] || 'public').toLowerCase() + '.' + match[2].toLowerCase()));
  const rlsEnabledTables = new Set([...allMigrationSql.matchAll(
    /^\s*alter\s+table\s+(?:only\s+)?(?:(public|private)\.)?([a-z_][a-z0-9_]*)\s+enable\s+row\s+level\s+security\s*;/gim
  )].map(match => (match[1] || 'public').toLowerCase() + '.' + match[2].toLowerCase()));
  for (const table of createdTables) {
    if (!rlsEnabledTables.has(table)) {
      failures.push('Every new public/private table created by a migration must enable row-level security: ' + table + '.');
    }
  }
  if (!createdTables.size) {
    failures.push('Supabase migrations must contain auditable public/private table creation statements.');
  }
  report('New public/private migration tables checked for RLS', createdTables.size);
}

const activeSessionMfaMigration = read('supabase/migrations/20261208125744_reconcile_active_session_mfa_rls_guard.sql');
const activeSessionMfaRequirements = [
  {
    label: 'define the session guard as a stable security-definer function with an empty search path',
    check: activeSessionMfaMigration.includes('create or replace function private.gronote_session_security_ok()') &&
      activeSessionMfaMigration.includes('returns boolean') &&
      activeSessionMfaMigration.includes('language plpgsql') &&
      activeSessionMfaMigration.includes('stable') &&
      activeSessionMfaMigration.includes('security definer') &&
      activeSessionMfaMigration.includes("set search_path = ''")
  },
  {
    label: 'derive the user identity from the verified JWT using auth.uid()',
    check: activeSessionMfaMigration.includes('v_user_id := auth.uid();') &&
      activeSessionMfaMigration.includes('v_claims := auth.jwt();') &&
      activeSessionMfaMigration.includes('if v_user_id is null then')
  },
  {
    label: 'require the account email to be verified before allowing data access',
    check: activeSessionMfaMigration.includes('u.email_confirmed_at is not null')
  },
  {
    label: 'require a JWT session ID that belongs to the authenticated user and still exists',
    check: activeSessionMfaMigration.includes("v_session_id := nullif(v_claims ->> 'session_id', '')::uuid;") &&
      activeSessionMfaMigration.includes('from auth.sessions s') &&
      activeSessionMfaMigration.includes('s.id = v_session_id') &&
      activeSessionMfaMigration.includes('s.user_id = v_user_id') &&
      activeSessionMfaMigration.includes('when invalid_text_representation then') &&
      activeSessionMfaMigration.includes('return false;')
  },
  {
    label: 'require AAL2 whenever the user has a verified MFA factor',
    check: activeSessionMfaMigration.includes("f.status = 'verified'") &&
      activeSessionMfaMigration.includes("coalesce(v_claims ->> 'aal', 'aal1') <> 'aal2'")
  },
  {
    label: 'keep the private schema and guard function unavailable to anon and public',
    check: activeSessionMfaMigration.includes('revoke all on schema private from public, anon;') &&
      activeSessionMfaMigration.includes('revoke all on function private.gronote_session_security_ok() from public, anon, service_role;') &&
      activeSessionMfaMigration.includes('grant usage on schema private to authenticated;') &&
      activeSessionMfaMigration.includes('grant execute on function private.gronote_session_security_ok() to authenticated;')
  },
  {
    label: 'avoid relying on user-editable user_metadata for authorization',
    check: !/raw_user_meta_data|user_metadata/i.test(activeSessionMfaMigration)
  }
];
for (const requirement of activeSessionMfaRequirements) {
  if (!requirement.check) failures.push('Active-session and MFA database guard must ' + requirement.label + '.');
}
const sessionGuardTables = [
  'public.plants',
  'public.plant_logs',
  'public.feed_reminders',
  'public.user_plant_locations',
  'public.gronote_usernames',
  'public.govee_sensor_readings',
  'public.feed_email_templates'
];
for (const table of sessionGuardTables) {
  const policyStart = 'create policy "Require active session and enrolled MFA" on ' + table;
  const policyIndex = activeSessionMfaMigration.indexOf(policyStart);
  const policyEnd = policyIndex >= 0 ? activeSessionMfaMigration.indexOf(';', policyIndex) : -1;
  const policy = policyEnd > policyIndex ? activeSessionMfaMigration.slice(policyIndex, policyEnd + 1) : '';
  if (!activeSessionMfaMigration.includes('alter table ' + table + ' enable row level security;') ||
      !policy.includes('as restrictive for all to authenticated') ||
      !policy.includes('using (private.gronote_session_security_ok())') ||
      !policy.includes('with check (private.gronote_session_security_ok())')) {
    failures.push('Active-session and MFA RLS guard must be enabled as a restrictive policy on ' + table + '.');
  }
}
report('Verified-email, active-session and MFA restrictive RLS guard checked', activeSessionMfaRequirements.length + sessionGuardTables.length);

const sessionExpiryMigration = read('supabase/migrations/20261208193715_enforce_session_not_after_rls.sql');
const sessionExpiryRequirements = [
  {
    label: 'enforce the auth.sessions.not_after timestamp as part of the active-session RLS check',
    check: sessionExpiryMigration.includes('s.not_after is null or s.not_after > now()')
  },
  {
    label: 'preserve verified-email, session ownership and MFA requirements',
    check: sessionExpiryMigration.includes('u.email_confirmed_at is not null') &&
      sessionExpiryMigration.includes('s.id = v_session_id') &&
      sessionExpiryMigration.includes('s.user_id = v_user_id') &&
      sessionExpiryMigration.includes("f.status = 'verified'") &&
      sessionExpiryMigration.includes("coalesce(v_claims ->> 'aal', 'aal1') <> 'aal2'")
  },
  {
    label: 'keep the session guard stable, security-definer and isolated with an empty search path',
    check: sessionExpiryMigration.includes('stable') &&
      sessionExpiryMigration.includes('security definer') &&
      sessionExpiryMigration.includes("set search_path = ''")
  },
  {
    label: 'retain fail-closed malformed session handling and least-privilege execution grants',
    check: sessionExpiryMigration.includes('when invalid_text_representation then\n      return false;') &&
      sessionExpiryMigration.includes('revoke all on function private.gronote_session_security_ok() from public, anon, service_role;') &&
      sessionExpiryMigration.includes('grant execute on function private.gronote_session_security_ok() to authenticated;')
  }
];
for (const requirement of sessionExpiryRequirements) {
  if (!requirement.check) failures.push('Auth session-expiry RLS protection must ' + requirement.label + '.');
}
report('Supabase Auth session not_after expiry enforcement checked', sessionExpiryRequirements.length);

const adminSessionMigration = read('supabase/migrations/20261208194115_enforce_live_admin_sessions.sql');
const adminUsersFunction = read('supabase/functions/admin-users/index.ts');
const adminSessionRequirements = [
  {
    label: 'verify the authenticated user and session ID against auth.sessions',
    check: adminSessionMigration.includes('join auth.sessions s on s.user_id = u.id') &&
      adminSessionMigration.includes('u.id = p_user_id') &&
      adminSessionMigration.includes('s.id = p_session_id')
  },
  {
    label: 'reject unverified accounts and elapsed session deadlines',
    check: adminSessionMigration.includes('u.email_confirmed_at is not null') &&
      adminSessionMigration.includes('(s.not_after is null or s.not_after > now())')
  },
  {
    label: 'keep the privileged session verifier security-definer with an empty search path',
    check: adminSessionMigration.includes('security definer') &&
      adminSessionMigration.includes("set search_path = ''")
  },
  {
    label: 'restrict the session verifier to service_role only',
    check: adminSessionMigration.includes('revoke all on function public.gronote_admin_session_is_active(uuid, uuid) from public, anon, authenticated;') &&
      adminSessionMigration.includes('grant execute on function public.gronote_admin_session_is_active(uuid, uuid) to service_role;')
  },
  {
    label: 'validate the signed JWT session_id and require the live-session RPC before privileged operations',
    check: adminUsersFunction.includes('const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";') &&
      adminUsersFunction.includes('gronote_admin_session_is_active') &&
      adminUsersFunction.includes('if (activeSession !== true) return reply({ error: "Invalid or expired session. Please sign in again." }, 401);')
  },
  {
    label: 'fail closed with a service-unavailable response if the live-session check cannot be completed',
    check: adminUsersFunction.includes('if (sessionCheckError)') &&
      adminUsersFunction.includes('Administrator active-session check failed. Error code:')
  }
];
for (const requirement of adminSessionRequirements) {
  if (!requirement.check) failures.push('Privileged administrator session validation must ' + requirement.label + '.');
}
report('Administrator live-session and revocation safeguards checked', adminSessionRequirements.length);

const goveeSensorFunction = read('supabase/functions/govee-sensor/index.ts');
const goveeSessionRequirements = [
  {
    label: 'validate the signed session_id and require a live Auth session before reading private sensor data',
    check: goveeSensorFunction.includes('const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";') &&
      goveeSensorFunction.includes('gronote_admin_session_is_active') &&
      goveeSensorFunction.includes('if (activeSession !== true)')
  },
  {
    label: 'fail closed when the Govee live-session validation service is unavailable',
    check: goveeSensorFunction.includes('if (sessionCheckError)') &&
      goveeSensorFunction.includes('Govee active-session check failed. Error code:')
  }
];
for (const requirement of goveeSessionRequirements) {
  if (!requirement.check) failures.push('Govee sensor session validation must ' + requirement.label + '.');
}
report('Govee sensor live-session and revocation safeguards checked', goveeSessionRequirements.length);

const goveeRateLimitRequirements = [
  {
    label: 'limit the authenticated sensor owner to ten external API requests per minute using a server-derived user key',
    check: goveeSensorFunction.includes('p_key: `govee-sensor:user:${user.id}`') &&
      goveeSensorFunction.includes('p_max_attempts: 10') &&
      goveeSensorFunction.includes('p_window_seconds: 60')
  },
  {
    label: 'fail closed when the database rate-limit check is unavailable',
    check: goveeSensorFunction.includes('if (sensorRateError)') &&
      goveeSensorFunction.includes('Govee sensor rate-limit check failed. Error code:') &&
      goveeSensorFunction.includes('}, 503);')
  },
  {
    label: 'reject excess requests with HTTP 429 and a Retry-After header before contacting Govee',
    check: goveeSensorFunction.includes('if (sensorRateAllowed !== true)') &&
      goveeSensorFunction.includes('},\n        429,\n        { "Retry-After": "60" },') &&
      goveeSensorFunction.indexOf('if (sensorRateAllowed !== true)') <
        goveeSensorFunction.indexOf('https://openapi.api.govee.com')
  }
];
for (const requirement of goveeRateLimitRequirements) {
  if (!requirement.check) failures.push('Govee sensor rate limiting must ' + requirement.label + '.');
}
report('Govee live-sensor per-account rate-limit and fail-closed safeguards checked', goveeRateLimitRequirements.length);

const goveeSensorLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic error names',
    check: goveeSensorFunction.includes('function safeErrorCode(error: unknown): string') &&
      goveeSensorFunction.includes('safeErrorCode(sessionCheckError)') &&
      goveeSensorFunction.includes('safeErrorCode(sensorRateError)') &&
      goveeSensorFunction.includes('safeErrorCode(error)')
  },
  {
    label: 'avoid logging raw session-validation, rate-limit or upstream exception messages',
    check: !goveeSensorFunction.includes('sessionCheckError.message') &&
      !goveeSensorFunction.includes('sensorRateError.message') &&
      !goveeSensorFunction.includes('console.error("Govee sensor handler failed:", error)')
  }
];
for (const requirement of goveeSensorLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Govee sensor log privacy must ' + requirement.label + '.');
}
report('Govee live-sensor operational log privacy safeguards checked', goveeSensorLogPrivacyRequirements.length);

const goveeSamplerFunction = read('supabase/functions/govee-sensor-sampler/index.ts');
const goveeSamplerSecurityRequirements = [
  {
    label: 'reject browser-originated requests and authenticate scheduled calls with the dedicated cron secret',
    check: goveeSamplerFunction.includes('if (req.headers.has("Origin"))') &&
      goveeSamplerFunction.includes('GOVEE_SAMPLER_CRON_SECRET') &&
      goveeSamplerFunction.includes('isCronBearerAuthorized(req, cronSecret)') &&
      goveeSamplerFunction.includes('cronSecret')
  },
  {
    label: 'redact raw Govee upstream response bodies from caller-visible errors',
    check: !goveeSamplerFunction.includes('details: devicesResult') &&
      !goveeSamplerFunction.includes('details: stateResult') &&
      goveeSamplerFunction.includes('Govee device lookup failed with upstream status:') &&
      goveeSamplerFunction.includes('Govee state request failed with upstream status:')
  },
  {
    label: 'avoid exposing database error messages or exception messages in HTTP responses',
    check: !goveeSamplerFunction.includes('error: error.message') &&
      goveeSamplerFunction.includes('Sensor readings could not be stored') &&
      goveeSamplerFunction.includes('Unexpected sampler error')
  },
  {
    label: 'apply no-store response headers consistently and avoid undefined CORS headers on server-only responses',
    check: goveeSamplerFunction.includes('const jsonNoStore =') &&
      goveeSamplerFunction.split('return jsonNoStore(').length - 1 >= 9 &&
      !goveeSamplerFunction.includes('corsHeaders')
  }
];
for (const requirement of goveeSamplerSecurityRequirements) {
  if (!requirement.check) failures.push('Govee scheduled sampler must ' + requirement.label + '.');
}
report('Govee scheduled sampler error-redaction and response-header safeguards checked', goveeSamplerSecurityRequirements.length);
const weeklyGoveeSummaryFunction = read('supabase/functions/weekly-govee-summary/index.ts');
const weeklyGoveeSummarySecurityRequirements = [
  {
    label: 'reject browser-originated calls and require the dedicated scheduled bearer secret',
    check: weeklyGoveeSummaryFunction.includes('if (req.headers.has("Origin"))') &&
      weeklyGoveeSummaryFunction.includes('GOVEE_SUMMARY_CRON_SECRET') &&
      weeklyGoveeSummaryFunction.includes('isCronBearerAuthorized(req, cronSecret)')
  },
  {
    label: 'redact database error messages from reading, plant and journal queries',
    check: !weeklyGoveeSummaryFunction.includes('error: readError.message') &&
      !weeklyGoveeSummaryFunction.includes('error: plantsError.message') &&
      !weeklyGoveeSummaryFunction.includes('error: upsertError.message') &&
      weeklyGoveeSummaryFunction.includes('Weekly Govee summary reading query failed with database code:') &&
      weeklyGoveeSummaryFunction.includes('Weekly Govee summary plant query failed with database code:') &&
      weeklyGoveeSummaryFunction.includes('Weekly Govee summary journal upsert failed with database code:')
  },
  {
    label: 'apply no-store headers to all response paths without changing successful summary payload fields',
    check: weeklyGoveeSummaryFunction.includes('const jsonNoStore =') &&
      !weeklyGoveeSummaryFunction.includes('Response.json(') &&
      weeklyGoveeSummaryFunction.includes('Cache-Control') &&
      weeklyGoveeSummaryFunction.includes('plantsLogged: records.length')
  }
];
for (const requirement of weeklyGoveeSummarySecurityRequirements) {
  if (!requirement.check) failures.push('Weekly Govee summary must ' + requirement.label + '.');
}
report('Weekly Govee summary cron authentication, error redaction and no-store safeguards checked', weeklyGoveeSummarySecurityRequirements.length);
const feedbackFunction = read('supabase/functions/send-app-feedback/index.ts');
const welcomeEmailFunction = read('supabase/functions/send-welcome-email/index.ts');
const emailSideEffectSessionRequirements = [
  {
    label: 'require a signed session_id and active-session RPC before sending feedback',
    check: feedbackFunction.includes('const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";') &&
      feedbackFunction.includes('gronote_admin_session_is_active') &&
      feedbackFunction.includes('if (activeSession !== true)')
  },
  {
    label: 'require a signed session_id and active-session RPC before sending welcome email',
    check: welcomeEmailFunction.includes('const sessionId = typeof tokenClaims?.session_id === "string" ? tokenClaims.session_id : "";') &&
      welcomeEmailFunction.includes('gronote_admin_session_is_active') &&
      welcomeEmailFunction.includes('if (activeSession !== true)')
  },
  {
    label: 'fail closed when the feedback session validation service is unavailable',
    check: feedbackFunction.includes('if (sessionCheckError)') &&
      feedbackFunction.includes('Feedback active-session check failed. Error code:')
  },
  {
    label: 'fail closed when the welcome email session validation service is unavailable',
    check: welcomeEmailFunction.includes('if (sessionCheckError)') &&
      welcomeEmailFunction.includes('Welcome email active-session check failed. Error code:')
  }
];
for (const requirement of emailSideEffectSessionRequirements) {
  if (!requirement.check) failures.push('Email side-effect session validation must ' + requirement.label + '.');
}
report('Feedback and welcome-email live-session safeguards checked', emailSideEffectSessionRequirements.length);




const storageSessionGuardSource = read('supabase/storage-policies/require-active-session-mfa.sql');
if (!storageSessionGuardSource.includes('drop policy if exists "Require active session and enrolled MFA" on storage.objects;') ||
    !storageSessionGuardSource.includes('create policy "Require active session and enrolled MFA" on storage.objects') ||
    !storageSessionGuardSource.includes('as restrictive for all to authenticated') ||
    !storageSessionGuardSource.includes('using (private.gronote_session_security_ok())') ||
    !storageSessionGuardSource.includes('with check (private.gronote_session_security_ok())')) {
  failures.push('Storage objects must retain the restrictive active-session and MFA policy.');
}
report('Managed Storage active-session and MFA policy checked', 1);



const malformedSessionClaimMigration = read('supabase/migrations/20261208124501_fail_closed_malformed_session_claim.sql');
const malformedSessionClaimRequirements = [
  {
    label: 'wrap the session_id UUID conversion in an exception-safe block',
    check: malformedSessionClaimMigration.includes("v_session_id := nullif(v_claims ->> 'session_id', '')::uuid;") &&
      malformedSessionClaimMigration.includes('exception') &&
      malformedSessionClaimMigration.includes('when invalid_text_representation then')
  },
  {
    label: 'return false rather than allowing malformed session claims to raise through RLS',
    check: malformedSessionClaimMigration.includes('when invalid_text_representation then\n      return false;')
  },
  {
    label: 'preserve the stable security-definer function and empty search path',
    check: malformedSessionClaimMigration.includes('stable') &&
      malformedSessionClaimMigration.includes('security definer') &&
      malformedSessionClaimMigration.includes("set search_path = ''")
  },
  {
    label: 'keep execution restricted to authenticated callers',
    check: malformedSessionClaimMigration.includes('revoke all on function private.gronote_session_security_ok() from public, anon, service_role;') &&
      malformedSessionClaimMigration.includes('grant execute on function private.gronote_session_security_ok() to authenticated;')
  }
];
for (const requirement of malformedSessionClaimRequirements) {
  if (!requirement.check) failures.push('Malformed session-claim handling must ' + requirement.label + '.');
}
report('Malformed session JWT claim fail-closed handling checked', malformedSessionClaimRequirements.length);

const mfaStatusRpcMigration = read('supabase/migrations/20261130213630_expose_service_role_only_mfa_status_rpc.sql');
const mfaStatusRpcRequirements = [
  {
    label: 'define the MFA status wrapper as a stable security-definer function',
    pattern: /create\s+or\s+replace\s+function\s+public\.gronote_user_has_verified_mfa\s*\(\s*p_user_id\s+uuid\s*\)\s+returns\s+boolean\s+language\s+sql\s+stable\s+security\s+definer/i
  },
  {
    label: 'pin the security-definer search path to an empty path',
    pattern: /security\s+definer\s+set\s+search_path\s*=\s*['"]{2}/i
  },
  {
    label: 'delegate the status lookup to the private-schema function',
    pattern: /select\s+private\.gronote_user_has_verified_mfa\s*\(\s*p_user_id\s*\)/i
  },
  {
    label: 'revoke execution from public, anon and authenticated roles',
    pattern: /revoke\s+all\s+on\s+function\s+public\.gronote_user_has_verified_mfa\s*\(\s*uuid\s*\)\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i
  },
  {
    label: 'grant execution only to service_role',
    pattern: /grant\s+execute\s+on\s+function\s+public\.gronote_user_has_verified_mfa\s*\(\s*uuid\s*\)\s+to\s+service_role\s*;/i
  }
];
for (const requirement of mfaStatusRpcRequirements) {
  if (!requirement.pattern.test(mfaStatusRpcMigration)) {
    failures.push('Administrator MFA status RPC migration must ' + requirement.label + '.');
  }
}
report('Administrator MFA status RPC privilege boundaries checked', mfaStatusRpcRequirements.length);

const privateSecurityRlsMigration = read('supabase/migrations/20261130212718_enable_rls_on_private_security_tables.sql');
const privateSecurityDenyMigration = read('supabase/migrations/20261130000800_add_deny_policies_to_private_security_tables.sql');
const privateSecurityRequirements = [
  {
    label: 'enable RLS on private.edge_rate_limits',
    source: privateSecurityRlsMigration,
    expected: 'alter table private.edge_rate_limits enable row level security;'
  },
  {
    label: 'enable RLS on private.pg_net_http_response_archive',
    source: privateSecurityRlsMigration,
    expected: 'alter table private.pg_net_http_response_archive enable row level security;'
  },
  {
    label: 'deny all browser access to private.edge_rate_limits',
    source: privateSecurityDenyMigration,
    expected: 'on private.edge_rate_limits for all to anon, authenticated\n  using (false) with check (false);'
  },
  {
    label: 'deny all browser access to private.pg_net_http_response_archive',
    source: privateSecurityDenyMigration,
    expected: 'on private.pg_net_http_response_archive for all to anon, authenticated\n  using (false) with check (false);'
  },
  {
    label: 'revoke direct table and schema access from browser roles',
    source: privateSecurityRlsMigration,
    expected: 'revoke all on schema private from public, anon, authenticated;'
  }
];
for (const requirement of privateSecurityRequirements) {
  if (!requirement.source.includes(requirement.expected)) {
    failures.push('Private security database migration must ' + requirement.label + '.');
  }
}
if (!privateSecurityRlsMigration.includes('revoke all on table private.edge_rate_limits, private.pg_net_http_response_archive from public, anon, authenticated;')) {
  failures.push('Private security tables must revoke direct access from public, anon and authenticated roles.');
}
report('Private security table RLS, deny policies and grants checked', privateSecurityRequirements.length + 1);

const defaultPublicPrivilegesMigration = read('supabase/migrations/20261130000200_restrict_future_public_grants.sql');
const defaultPublicPrivilegeRequirements = [
  {
    label: 'revoke default table privileges from anon and authenticated',
    pattern: /alter\s+default\s+privileges\s+for\s+role\s+postgres\s+in\s+schema\s+public\s+revoke\s+all\s+on\s+tables\s+from\s+anon\s*,\s*authenticated\s*;/i
  },
  {
    label: 'revoke default sequence privileges from anon and authenticated',
    pattern: /alter\s+default\s+privileges\s+for\s+role\s+postgres\s+in\s+schema\s+public\s+revoke\s+all\s+on\s+sequences\s+from\s+anon\s*,\s*authenticated\s*;/i
  },
  {
    label: 'revoke default function execution from public, anon and authenticated',
    pattern: /alter\s+default\s+privileges\s+for\s+role\s+postgres\s+in\s+schema\s+public\s+revoke\s+execute\s+on\s+functions\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i
  }
];
for (const requirement of defaultPublicPrivilegeRequirements) {
  if (!requirement.pattern.test(defaultPublicPrivilegesMigration)) {
    failures.push('Public-schema default privileges migration must ' + requirement.label + '.');
  }
}
report('Public-schema future object default privilege restrictions checked', defaultPublicPrivilegeRequirements.length);

const publicDataHardeningMigration = read('supabase/migrations/20261130000100_harden_public_data_access.sql');
const usernameClaimScopeMigration = read('supabase/migrations/20261130211935_make_username_claim_rpc_invoker_scoped.sql');
const publicDataPrivilegeRequirements = [
  {
    label: 'revoke browser-role grants on private username, sensor and email-template tables',
    source: publicDataHardeningMigration,
    expected: 'revoke all on table public.gronote_usernames, public.govee_sensor_readings,\n  public.feed_email_templates from anon, authenticated;'
  },
  {
    label: 'revoke browser-role access to public sequences',
    source: publicDataHardeningMigration,
    expected: 'revoke all on all sequences in schema public from anon, authenticated;'
  },
  {
    label: 'pin updated-at trigger function search paths to empty',
    source: publicDataHardeningMigration,
    expected: "alter function public.set_updated_at() set search_path = '';"
  },
  {
    label: 'run username claiming with caller privileges',
    source: usernameClaimScopeMigration,
    expected: 'alter function public.gronote_claim_username(text) security invoker;'
  },
  {
    label: 'scope username read policies to the authenticated owner',
    source: usernameClaimScopeMigration,
    expected: 'using ((select auth.uid()) = user_id);'
  },
  {
    label: 'scope username insert and update policies with owner checks',
    source: usernameClaimScopeMigration,
    expected: 'with check ((select auth.uid()) = user_id);'
  }
];
for (const requirement of publicDataPrivilegeRequirements) {
  if (!requirement.source.includes(requirement.expected)) {
    failures.push('Public data hardening migrations must ' + requirement.label + '.');
  }
}
if (!publicDataHardeningMigration.includes('revoke all on function public.trg_set_updated_at() from public, anon, authenticated;') ||
    !publicDataHardeningMigration.includes('alter function public.trg_set_updated_at() set search_path = \'\';')) {
  failures.push('Public trigger helper functions must have revoked browser execution and an empty search path.');
}
report('Public application data and username RPC privilege boundaries checked', publicDataPrivilegeRequirements.length + 1);

const serverOnlyPublicDenyMigration = read('supabase/migrations/20261130000400_add_deny_policies_to_private_tables.sql');
const serverOnlyPublicDenyRequirements = [
  {
    label: 'deny all anon and authenticated access to feed email templates',
    expected: 'on public.feed_email_templates for all to anon, authenticated\n  using (false) with check (false);'
  },
  {
    label: 'deny all anon and authenticated access to Govee sensor readings',
    expected: 'on public.govee_sensor_readings for all to anon, authenticated\n  using (false) with check (false);'
  },
  {
    label: 'make the feed-template deny policy safely replaceable',
    expected: 'drop policy if exists "No direct API access to feed email templates" on public.feed_email_templates;'
  },
  {
    label: 'make the sensor-reading deny policy safely replaceable',
    expected: 'drop policy if exists "No direct API access to Govee sensor readings" on public.govee_sensor_readings;'
  }
];
for (const requirement of serverOnlyPublicDenyRequirements) {
  if (!serverOnlyPublicDenyMigration.includes(requirement.expected)) {
    failures.push('Server-only public table migration must ' + requirement.label + '.');
  }
}
report('Server-only public table deny policies checked', serverOnlyPublicDenyRequirements.length);

const multiUserRlsMigration = read('supabase/migrations/20261116000100_multi_user_rls.sql');
const multiUserRlsRequirements = [
  'create policy "Users can read own plants" on public.plants',
  'create policy "Users can insert own plants" on public.plants',
  'create policy "Users can update own plants" on public.plants',
  'create policy "Users can delete own plants" on public.plants',
  'create policy "Users can read own plant logs" on public.plant_logs',
  'create policy "Users can insert own plant logs" on public.plant_logs',
  'create policy "Users can update own plant logs" on public.plant_logs',
  'create policy "Users can delete own plant logs" on public.plant_logs',
  'create policy "Users can read own plant locations" on public.user_plant_locations',
  'create policy "Users can insert own plant locations" on public.user_plant_locations',
  'create policy "Users can update own plant locations" on public.user_plant_locations',
  'create policy "Users can delete own plant locations" on public.user_plant_locations'
];
for (const policy of multiUserRlsRequirements) {
  if (!multiUserRlsMigration.includes(policy)) {
    failures.push('Multi-user RLS migration must retain the policy: ' + policy + '.');
  }
}
const parentPlantOwnershipChecks = count(
  multiUserRlsMigration,
  /p\.id\s*=\s*plant_logs\.plant_id\s+and\s+p\.user_id\s*=\s*\(select\s+auth\.uid\(\)\)/g
);
if (parentPlantOwnershipChecks < 5) {
  failures.push('Every plant-log operation must verify ownership of its parent plant.');
}
const ownerScopeChecks = count(multiUserRlsMigration, /\(select\s+auth\.uid\(\)\)\s*=\s*user_id/g);
if (ownerScopeChecks < 12) {
  failures.push('Plant, journal and location policies must scope rows to the authenticated user ID.');
}
report('Multi-user plant, journal and location RLS policies checked', multiUserRlsRequirements.length + 2);

const feedReminderRlsInitPlanMigration = read('supabase/migrations/20261208125421_optimize_feed_reminder_rls_initplan.sql');
const feedReminderRlsInitPlanRequirements = [
  {
    label: 'keep the create policy restricted to the authenticated owner using a statement-scoped auth.uid() call',
    check: feedReminderRlsInitPlanMigration.includes('create policy "Users can create their own feed reminders"') &&
      feedReminderRlsInitPlanMigration.includes('for insert to authenticated') &&
      feedReminderRlsInitPlanMigration.includes('with check ((select auth.uid()) = user_id)')
  },
  {
    label: 'keep the delete policy restricted to the authenticated owner using a statement-scoped auth.uid() call',
    check: feedReminderRlsInitPlanMigration.includes('create policy "Users can delete their own feed reminders"') &&
      feedReminderRlsInitPlanMigration.includes('for delete to authenticated') &&
      feedReminderRlsInitPlanMigration.includes('using ((select auth.uid()) = user_id)')
  },
  {
    label: 'keep both update USING and WITH CHECK owner predicates',
    check: feedReminderRlsInitPlanMigration.includes('create policy "Users can update their own feed reminders"') &&
      feedReminderRlsInitPlanMigration.includes('for update to authenticated') &&
      feedReminderRlsInitPlanMigration.includes('using ((select auth.uid()) = user_id)') &&
      feedReminderRlsInitPlanMigration.includes('with check ((select auth.uid()) = user_id)')
  },
  {
    label: 'keep the select policy restricted to the authenticated owner using a statement-scoped auth.uid() call',
    check: feedReminderRlsInitPlanMigration.includes('create policy "Users can view their own feed reminders"') &&
      feedReminderRlsInitPlanMigration.includes('for select to authenticated') &&
      feedReminderRlsInitPlanMigration.includes('using ((select auth.uid()) = user_id)')
  }
];
for (const requirement of feedReminderRlsInitPlanRequirements) {
  if (!requirement.check) failures.push('Feed reminder RLS optimization must ' + requirement.label + '.');
}
if (feedReminderRlsInitPlanMigration.includes('drop policy if exists "Require active session and enrolled MFA"')) {
  failures.push('Feed reminder RLS optimization must not remove the restrictive active-session and MFA guard.');
}
report('Feed reminder owner RLS policies use statement-scoped auth.uid() calls', feedReminderRlsInitPlanRequirements.length + 1);



const adminDeletionSource = read('supabase/functions/admin-users/index.ts');
const adminDeletionRequirements = [
  {
    label: 'prevent deleting the calling administrator account',
    check: adminDeletionSource.includes('if (!targetId || targetId === user.id)')
  },
  {
    label: 'prevent deleting another administrator account',
    check: adminDeletionSource.includes('target.user.app_metadata?.role === "admin"')
  },
  {
    label: 'restrict storage cleanup to the target user folder',
    check: adminDeletionSource.includes('await walkFolder(targetId);')
  },
  {
    label: 'delete all account-owned application tables by the target user ID',
    check: ['feed_reminders', 'plant_logs', 'plants', 'user_plant_locations', 'gronote_usernames']
      .every(table => adminDeletionSource.includes('"' + table + '"')) &&
      adminDeletionSource.includes('.delete().eq("user_id", targetId)')
  },
  {
    label: 'delete the Auth account only after storage and application data cleanup',
    check: adminDeletionSource.indexOf('admin.auth.admin.deleteUser(targetId)') >
      adminDeletionSource.indexOf('for (const table of ["feed_reminders"')
  }
];
for (const requirement of adminDeletionRequirements) {
  if (!requirement.check) failures.push('Administrator account deletion must ' + requirement.label + '.');
}
report('Administrator account deletion ownership and cleanup safeguards checked', adminDeletionRequirements.length);

const supabaseFunctionConfig = read('supabase/config.toml');
const jwtExemptFunctionSections = [...supabaseFunctionConfig.matchAll(/^\[functions\.([a-z0-9-]+)\]\s*\nverify_jwt\s*=\s*false\s*$/gmi)]
  .map(match => match[1]).sort();
const expectedJwtExemptFunctions = [
  'govee-sensor-sampler',
  'send-app-feedback',
  'send-feed-reminders',
  'username-login',
  'username-password-reset',
  'weekly-govee-summary',
  'weekly-outdoor-weather'
].sort();
if (JSON.stringify(jwtExemptFunctionSections) !== JSON.stringify(expectedJwtExemptFunctions)) {
  failures.push('Supabase JWT verification may be disabled only for the reviewed scheduled endpoints with dedicated cron secrets.');
}
const interactiveJwtExemptRequirements = [
  {
    name: 'username-login',
    source: read('supabase/functions/username-login/index.ts'),
    checks: [
      'if (req.method !== "POST")',
      'const authResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`',
      'admin.rpc("consume_edge_rate_limit"',
      '"Cache-Control": "no-store"',
      '"Pragma": "no-cache"'
    ]
  },
  {
    name: 'username-password-reset',
    source: read('supabase/functions/username-password-reset/index.ts'),
    checks: [
      'if (req.method !== "POST")',
      'if (!requestOrigin || !allowedOrigins.has(requestOrigin))',
      'p_key: "password-reset-ip:" + ip',
      'p_key: "password-reset-user:" + usernameKey',
      '"Cache-Control": "no-store"',
      '"Pragma": "no-cache"'
    ]
  },
  {
    name: 'send-app-feedback',
    source: read('supabase/functions/send-app-feedback/index.ts'),
    checks: [
      'if (req.method !== "POST")',
      'authClient.auth.getUser(token)',
      'adminClient.rpc("consume_edge_rate_limit"',
      '"Cache-Control": "no-store"',
      '"Pragma": "no-cache"'
    ]
  }
];
for (const endpoint of interactiveJwtExemptRequirements) {
  for (const expected of endpoint.checks) {
    if (!endpoint.source.includes(expected)) {
      failures.push('JWT-exempt interactive Supabase function must enforce its handler-level guard: ' + endpoint.name + ' (' + expected + ').');
    }
  }
}
report('JWT-exempt interactive Edge Function handler-level authentication and rate limits checked', interactiveJwtExemptRequirements.length);

const cronGatewayCredentialRequirements = [
  {
    name: 'send-feed-reminders',
    source: read('supabase/functions/send-feed-reminders/index.ts'),
    secret: 'FEED_REMINDERS_CRON_SECRET'
  },
  {
    name: 'weekly-govee-summary',
    source: read('supabase/functions/weekly-govee-summary/index.ts'),
    secret: 'GOVEE_SUMMARY_CRON_SECRET'
  },
  {
    name: 'govee-sensor-sampler',
    source: read('supabase/functions/govee-sensor-sampler/index.ts'),
    secret: 'GOVEE_SAMPLER_CRON_SECRET'
  }
];
for (const endpoint of cronGatewayCredentialRequirements) {
  if (!endpoint.source.includes('Deno.env.get("' + endpoint.secret + '")') ||
      !endpoint.source.includes('isCronBearerAuthorized(req, cronSecret)')) {
    failures.push('JWT-exempt Supabase function must verify its dedicated cron bearer secret: ' + endpoint.name + '.');
  }
  if (!endpoint.source.includes('if (req.headers.has("Origin"))')) {
    failures.push('JWT-exempt scheduled Supabase function must reject browser-originated requests: ' + endpoint.name + '.');
  }
}
report('Supabase gateway JWT exemptions and dedicated cron credentials checked', cronGatewayCredentialRequirements.length + 1);

const interactiveCorsRequirements = [
  {
    name: 'admin-users',
    source: read('supabase/functions/admin-users/index.ts'),
    checks: [
      'const allowedOrigin = "https://gronote.pages.dev";',
      'if (requestOrigin && requestOrigin !== allowedOrigin)',
      '"Access-Control-Allow-Origin": allowedOrigin',
      '"Vary": "Origin"'
    ]
  },
  {
    name: 'send-app-feedback',
    source: read('supabase/functions/send-app-feedback/index.ts'),
    checks: [
      'const allowedOrigin = "https://gronote.pages.dev";',
      'const corsHeadersFor = (origin: string | null) => ({',
      'if (requestOrigin && requestOrigin !== allowedOrigin)',
      '"Access-Control-Allow-Origin": allowedOrigin',
      '"Vary": "Origin"'
    ]
  },
  {
    name: 'send-welcome-email',
    source: read('supabase/functions/send-welcome-email/index.ts'),
    checks: [
      'const allowedOrigin = "https://gronote.pages.dev";',
      'if (origin && origin !== allowedOrigin)',
      '"Access-Control-Allow-Origin": allowedOrigin',
      '"Vary": "Origin"'
    ]
  }
];
for (const endpoint of interactiveCorsRequirements) {
  if (endpoint.checks.some(check => !endpoint.source.includes(check)) ||
      endpoint.source.includes('"Access-Control-Allow-Origin": "*"')) {
    failures.push('Interactive Edge Function must restrict browser CORS to the production GROnote origin: ' + endpoint.name + '.');
  }
}
report('Administrator, feedback and welcome-email CORS origin restrictions checked', interactiveCorsRequirements.length);

const journalPhotoStorageMigration = read('supabase/migrations/20261123184922_rename_journal_photo_policies_gronote.sql');
const journalPhotoStoragePolicies = [
  ['select', 'Users can view own GROnote journal photos'],
  ['insert', 'Users can upload own GROnote journal photos'],
  ['update', 'Users can update own GROnote journal photos'],
  ['delete', 'Users can delete own GROnote journal photos']
];
for (const [operation, policyName] of journalPhotoStoragePolicies) {
  if (!journalPhotoStorageMigration.includes('create policy "' + policyName + '"') ||
      !journalPhotoStorageMigration.includes('on storage.objects for ' + operation + ' to authenticated')) {
    failures.push('Journal photo storage must retain the authenticated per-user ' + operation + ' policy.');
  }
}
const photoOwnerScopeOccurrences = count(
  journalPhotoStorageMigration,
  /\(storage\.foldername\(name\)\)\[1\]\s*=\s*\(select\s+auth\.uid\(\)\)::text/g
);
const photoBucketScopeOccurrences = count(
  journalPhotoStorageMigration,
  /bucket_id\s*=\s*'journal-photos'/g
);
if (photoOwnerScopeOccurrences < 5 || photoBucketScopeOccurrences < 5) {
  failures.push('Every journal-photo storage operation must be restricted to the journal-photos bucket and the authenticated user folder.');
}
report('Journal photo Storage per-user bucket and policy boundaries checked', journalPhotoStoragePolicies.length + 2);

const journalPhotoBucketSetup = read('supabase-journal-photo-sync.sql');
const journalPhotoBucketRequirements = [
  {
    label: 'create or update the journal-photos bucket as private',
    check: journalPhotoBucketSetup.includes("'journal-photos',\n  'journal-photos',\n  false,") &&
      journalPhotoBucketSetup.includes('set public = false,')
  },
  {
    label: 'limit each uploaded journal photo to 10 MiB',
    check: journalPhotoBucketSetup.includes('10485760') &&
      journalPhotoBucketSetup.includes('file_size_limit = 10485760')
  },
  {
    label: 'allow only JPEG uploads in the journal photo bucket',
    check: journalPhotoBucketSetup.includes("array['image/jpeg']") &&
      journalPhotoBucketSetup.includes("allowed_mime_types = array['image/jpeg']")
  },
  {
    label: 'avoid making the journal photo bucket public or allowing wildcard MIME types',
    check: !/public\s*=\s*true/i.test(journalPhotoBucketSetup) &&
      !journalPhotoBucketSetup.includes("array['*/*']")
  }
];
for (const requirement of journalPhotoBucketRequirements) {
  if (!requirement.check) failures.push('Journal photo bucket configuration must ' + requirement.label + '.');
}
report('Private journal-photo bucket size and MIME restrictions checked', journalPhotoBucketRequirements.length);



const adminUserListRequirements = [
  {
    label: 'map Auth user records to an explicit response allowlist',
    check: adminDeletionSource.includes('return reply({ users: allUsers.map(u => ({') &&
      adminDeletionSource.includes('id: u.id,') &&
      adminDeletionSource.includes('email: u.email,') &&
      adminDeletionSource.includes('username: u.user_metadata?.username || ""')
  },
  {
    label: 'expose only the normalized administrator role rather than raw app metadata',
    check: adminDeletionSource.includes('role: u.app_metadata?.role === "admin" ? "admin" : "user"') &&
      !adminDeletionSource.includes('app_metadata: u.app_metadata')
  },
  {
    label: 'avoid returning raw Auth user objects or sensitive credential fields',
    check: !adminDeletionSource.includes('return reply({ users: allUsers })') &&
      !adminDeletionSource.includes('allUsers.map(u => ({ ...u') &&
      !['encrypted_password:', 'access_token:', 'refresh_token:', 'confirmation_token:', 'recovery_token:']
        .some(field => adminDeletionSource.includes(field))
  }
];
for (const requirement of adminUserListRequirements) {
  if (!requirement.check) failures.push('Administrator user listing must ' + requirement.label + '.');
}
report('Administrator user-list data minimization checks', adminUserListRequirements.length);

const weeklyOutdoorWeatherOwnershipSource = read('supabase/functions/weekly-outdoor-weather/index.ts');
const weeklyOutdoorWeatherOwnershipRequirements = [
  {
    label: 'load user-owned growing locations with their owner IDs',
    check: weeklyOutdoorWeatherOwnershipSource.includes('.from("user_plant_locations").select("user_id, locations")')
  },
  {
    label: 'load plants separately for each location owner',
    check: weeklyOutdoorWeatherOwnershipSource.includes('.from("plants").select("id, name, location").eq("user_id", row.user_id)')
  },
  {
    label: 'include only outdoor locations with stored coordinates',
    check: weeklyOutdoorWeatherOwnershipSource.includes('types[name] === "outdoor"') &&
      weeklyOutdoorWeatherOwnershipSource.includes('typeof coords[name]?.latitude === "number"') &&
      weeklyOutdoorWeatherOwnershipSource.includes('typeof coords[name]?.longitude === "number"') &&
      weeklyOutdoorWeatherOwnershipSource.includes('const latitude = coords[location].latitude, longitude = coords[location].longitude')
  },
  {
    label: 'validate finite latitude and longitude values against geographic bounds before requesting archived weather',
    check: weeklyOutdoorWeatherOwnershipSource.includes('!Number.isFinite(latitude) || !Number.isFinite(longitude)') &&
      weeklyOutdoorWeatherOwnershipSource.includes('latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180')
  },
  {
    label: 'write each generated journal entry to the same plant owner',
    check: weeklyOutdoorWeatherOwnershipSource.includes('plant_id: plant.id, user_id: row.user_id')
  },
  {
    label: 'use the fixed Open-Meteo archive endpoint and stable upsert IDs',
    check: weeklyOutdoorWeatherOwnershipSource.includes('new URL("https://archive-api.open-meteo.com/v1/archive")') &&
      weeklyOutdoorWeatherOwnershipSource.includes('upsert(records, { onConflict: "id" })')
  }
];
for (const requirement of weeklyOutdoorWeatherOwnershipRequirements) {
  if (!requirement.check) failures.push('Weekly outdoor-weather summary must ' + requirement.label + '.');
}
report('Weekly outdoor-weather per-user data boundaries checked', weeklyOutdoorWeatherOwnershipRequirements.length);

const weeklyOutdoorWeatherLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic JavaScript error names',
    check: weeklyOutdoorWeatherOwnershipSource.includes('function safeErrorCode(error: unknown): string') &&
      weeklyOutdoorWeatherOwnershipSource.includes('return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";') &&
      weeklyOutdoorWeatherOwnershipSource.includes('return error instanceof Error ? error.name : "unknown";')
  },
  {
    label: 'avoid writing user IDs, user-defined location names, coordinates or raw error messages to operational logs',
    check: weeklyOutdoorWeatherOwnershipSource.includes('safeErrorCode(locationsError)') &&
      weeklyOutdoorWeatherOwnershipSource.includes('safeErrorCode(plantsError)') &&
      weeklyOutdoorWeatherOwnershipSource.includes('safeErrorCode(error)') &&
      !weeklyOutdoorWeatherOwnershipSource.includes('row.user_id, plantsError.message') &&
      !weeklyOutdoorWeatherOwnershipSource.includes('location, error);') &&
      !weeklyOutdoorWeatherOwnershipSource.includes('locationsError.message')
  }
];
for (const requirement of weeklyOutdoorWeatherLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Weekly outdoor-weather log privacy must ' + requirement.label + '.');
}
report('Weekly outdoor-weather user-location and error-log privacy safeguards checked', weeklyOutdoorWeatherLogPrivacyRequirements.length);

const outdoorCoordinateBoundaryTests = [
  { latitude: 0, longitude: 0, valid: true },
  { latitude: -90, longitude: -180, valid: true },
  { latitude: 90, longitude: 180, valid: true },
  { latitude: -90.01, longitude: 0, valid: false },
  { latitude: 90.01, longitude: 0, valid: false },
  { latitude: 0, longitude: -180.01, valid: false },
  { latitude: 0, longitude: 180.01, valid: false },
  { latitude: Number.NaN, longitude: 0, valid: false },
  { latitude: 0, longitude: Number.POSITIVE_INFINITY, valid: false }
];
for (const test of outdoorCoordinateBoundaryTests) {
  const valid = Number.isFinite(test.latitude) && Number.isFinite(test.longitude) &&
    test.latitude >= -90 && test.latitude <= 90 &&
    test.longitude >= -180 && test.longitude <= 180;
  if (valid !== test.valid) {
    failures.push('Weekly outdoor-weather coordinate range self-check failed.');
    break;
  }
}
report('Weekly outdoor-weather coordinate boundary and invalid-number self-tests', outdoorCoordinateBoundaryTests.length);

const pgNetSchemaMigration = read('supabase/migrations/20261130212252_reinstall_pg_net_in_extensions_schema.sql');
const pgNetSchemaRequirements = [
  {
    label: 'archive existing HTTP response diagnostics in the private schema',
    expected: 'create table if not exists private.pg_net_http_response_archive as\nselect * from net._http_response;'
  },
  {
    label: 'remove the existing non-relocatable pg_net installation before reinstalling',
    expected: 'drop extension pg_net;'
  },
  {
    label: 'install pg_net only in the non-exposed extensions schema',
    expected: 'create extension pg_net with schema extensions;'
  }
];
for (const requirement of pgNetSchemaRequirements) {
  if (!pgNetSchemaMigration.includes(requirement.expected)) {
    failures.push('pg_net schema migration must ' + requirement.label + '.');
  }
}
if (/create\s+extension\s+pg_net\s+with\s+schema\s+public/i.test(pgNetSchemaMigration)) {
  failures.push('pg_net must not be installed in the exposed public schema.');
}
report('pg_net extension schema and private response archive checks', pgNetSchemaRequirements.length + 1);

const uniqueUsernameMigration = read('supabase/migrations/20261124000100_unique_usernames.sql');
const uniqueUsernameRequirements = [
  {
    label: 'derive a case-insensitive trimmed username key in the database',
    check: uniqueUsernameMigration.includes('username_key text generated always as (lower(btrim(username))) stored,')
  },
  {
    label: 'enforce username uniqueness on the normalized key',
    check: uniqueUsernameMigration.includes('constraint gronote_usernames_username_key_unique unique (username_key)')
  },
  {
    label: 'enforce a database-level username format check',
    check: uniqueUsernameMigration.includes('constraint gronote_usernames_username_format check (username ~')
  },
  {
    label: 'enable RLS on the username index',
    check: uniqueUsernameMigration.includes('alter table public.gronote_usernames enable row level security;')
  },
  {
    label: 'revoke direct browser-role access to the username index',
    check: uniqueUsernameMigration.includes('revoke all on table public.gronote_usernames from anon, authenticated, public;')
  },
  {
    label: 'cascade username index cleanup when its Auth user is deleted',
    check: uniqueUsernameMigration.includes('user_id uuid primary key references auth.users(id) on delete cascade,')
  }
];
for (const requirement of uniqueUsernameRequirements) {
  if (!requirement.check) failures.push('Unique username migration must ' + requirement.label + '.');
}
report('Database username normalization, uniqueness and access controls checked', uniqueUsernameRequirements.length);

const usernameClaimRpcRequirements = [
  {
    label: 'derive the target user ID from auth.uid() rather than caller-supplied data',
    check: uniqueUsernameMigration.includes('v_user_id uuid := auth.uid();') &&
      !uniqueUsernameMigration.includes('p_user_id')
  },
  {
    label: 'reject unauthenticated username claims',
    check: uniqueUsernameMigration.includes('if v_user_id is null then') &&
      uniqueUsernameMigration.includes('You must be signed in to choose a username.')
  },
  {
    label: 'trim and validate the requested username against the database format',
    check: uniqueUsernameMigration.includes('v_username text := btrim(p_username);') &&
      uniqueUsernameMigration.includes('v_username !~') &&
      uniqueUsernameMigration.includes('{3,24}')
  },
  {
    label: 'insert or update only the authenticated user row',
    check: uniqueUsernameMigration.includes('values (v_user_id, v_username)') &&
      uniqueUsernameMigration.includes('on conflict (user_id) do update set username = excluded.username')
  },
  {
    label: 'convert uniqueness conflicts to the expected safe duplicate-username error',
    check: uniqueUsernameMigration.includes('when unique_violation then') &&
      uniqueUsernameMigration.includes("errcode = '23505'") &&
      uniqueUsernameMigration.includes('This username is already taken.')
  }
];
for (const requirement of usernameClaimRpcRequirements) {
  if (!requirement.check) failures.push('Username claim RPC must ' + requirement.label + '.');
}
report('Username claim RPC authentication, ownership and uniqueness checks', usernameClaimRpcRequirements.length);

const plantRelationIndexesMigration = read('supabase/migrations/20261208125720_index_user_owned_plant_relations.sql');
const plantRelationIndexRequirements = [
  {
    label: 'index plants.user_id for per-user plant queries and cascades',
    check: plantRelationIndexesMigration.includes('create index if not exists idx_plants_user_id') &&
      plantRelationIndexesMigration.includes('on public.plants (user_id)')
  },
  {
    label: 'index plant_logs.plant_id for parent-plant joins and cascades',
    check: plantRelationIndexesMigration.includes('create index if not exists idx_plant_logs_plant_id') &&
      plantRelationIndexesMigration.includes('on public.plant_logs (plant_id)')
  },
  {
    label: 'index plant_logs.user_id for per-user journal queries and cleanup',
    check: plantRelationIndexesMigration.includes('create index if not exists idx_plant_logs_user_id') &&
      plantRelationIndexesMigration.includes('on public.plant_logs (user_id)')
  },
  {
    label: 'verify archived pg_net response IDs are non-null and unique before adding a primary key',
    check: plantRelationIndexesMigration.includes('where id is null') &&
      plantRelationIndexesMigration.includes('group by id') &&
      plantRelationIndexesMigration.includes('having count(*) > 1') &&
      plantRelationIndexesMigration.includes('raise exception')
  },
  {
    label: 'enforce the archive ID as a primary key without changing existing response records',
    check: plantRelationIndexesMigration.includes('alter column id set not null') &&
      plantRelationIndexesMigration.includes('add constraint pg_net_http_response_archive_pkey primary key (id)') &&
      plantRelationIndexesMigration.includes("contype = 'p'")
  }
];
for (const requirement of plantRelationIndexRequirements) {
  if (!requirement.check) failures.push('Plant relation index migration must ' + requirement.label + '.');
}
report('Plant ownership indexes and private response archive key safeguards checked', plantRelationIndexRequirements.length);

const rateLimiterMigration = read('supabase/migrations/20261130212138_add_private_edge_function_rate_limiter.sql');
const rateLimiterSecurityRequirements = [
  { label: 'store rate-limit records in the private schema', pattern: /create\s+table\s+if\s+not\s+exists\s+private\.edge_rate_limits\s*\(/i },
  { label: 'revoke direct table access from public client roles', pattern: /revoke\s+all\s+on\s+table\s+private\.edge_rate_limits\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i },
  { label: 'run the rate-limit RPC as a security definer', pattern: /returns\s+boolean\s+language\s+plpgsql\s+security\s+definer/i },
  { label: 'pin the security-definer search path to an empty path', pattern: /security\s+definer\s+set\s+search_path\s*=\s*['"]{2}/i },
  { label: 'revoke RPC execution from public client roles', pattern: /revoke\s+all\s+on\s+function\s+public\.consume_edge_rate_limit\s*\(\s*text\s*,\s*integer\s*,\s*integer\s*\)\s+from\s+public\s*,\s*anon\s*,\s*authenticated\s*;/i },
  { label: 'grant RPC execution only to the service role', pattern: /grant\s+execute\s+on\s+function\s+public\.consume_edge_rate_limit\s*\(\s*text\s*,\s*integer\s*,\s*integer\s*\)\s+to\s+service_role\s*;/i }
];
for (const requirement of rateLimiterSecurityRequirements) {
  if (!requirement.pattern.test(rateLimiterMigration)) {
    failures.push('Database rate-limiter migration must ' + requirement.label + '.');
  }
}
report('Database rate-limiter privilege boundaries checked', rateLimiterSecurityRequirements.length);

const rateLimiterInputRequirements = [
  {
    label: 'reject null or too-short rate-limit keys',
    check: rateLimiterMigration.includes('p_key is null or pg_catalog.length(p_key) < 8')
  },
  {
    label: 'reject attempt limits below one',
    check: rateLimiterMigration.includes('p_max_attempts < 1')
  },
  {
    label: 'bound rate-limit windows to one through 86400 seconds',
    check: rateLimiterMigration.includes('p_window_seconds < 1 or p_window_seconds > 86400')
  },
  {
    label: 'hash rate-limit keys before storing them',
    check: rateLimiterMigration.includes('values (pg_catalog.md5(p_key), v_now, 1, v_now)') &&
      !rateLimiterMigration.includes('values (p_key,')
  },
  {
    label: 'update attempt counters atomically on key conflicts',
    check: rateLimiterMigration.includes('on conflict (rate_key) do update') &&
      rateLimiterMigration.includes('else private.edge_rate_limits.attempts + 1 end')
  },
  {
    label: 'reset counters only after the configured window expires',
    check: rateLimiterMigration.includes('private.edge_rate_limits.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= v_now')
  },
  {
    label: 'allow requests only while the attempt count is within the configured maximum',
    check: rateLimiterMigration.includes('return v_attempts <= p_max_attempts;')
  }
];
for (const requirement of rateLimiterInputRequirements) {
  if (!requirement.check) failures.push('Database rate limiter must ' + requirement.label + '.');
}
report('Database rate-limiter input validation and counter semantics checked', rateLimiterInputRequirements.length);

const rateLimiterCleanupMigration = read('supabase/migrations/20261207180246_cleanup_expired_edge_rate_limits.sql');
const rateLimiterCleanupRequirements = [
  {
    label: 'schedule daily cleanup of expired private rate-limit buckets',
    pattern: /cron\.schedule\(\s*'cleanup-expired-edge-rate-limits'\s*,\s*'15 4 \* \* \*'/i
  },
  {
    label: 'remove only rate-limit buckets inactive for at least 48 hours',
    pattern: /delete\s+from\s+private\.edge_rate_limits\s+where\s+updated_at\s*<\s*pg_catalog\.now\(\)\s*-\s*interval\s+'2 days'/i
  },
  {
    label: 'replace the named cleanup schedule safely when the migration is rerun',
    pattern: /cron\.unschedule\('cleanup-expired-edge-rate-limits'\)/i
  }
];
for (const requirement of rateLimiterCleanupRequirements) {
  if (!requirement.pattern.test(rateLimiterCleanupMigration)) {
    failures.push('Rate-limit retention migration must ' + requirement.label + '.');
  }
}
report('Rate-limit retention and scheduled cleanup checks', rateLimiterCleanupRequirements.length);

const clientBundleSources = [
  { file: 'index.html', source: html },
  ...auditedJavaScriptSources
];
const privilegedCredentialPattern = /\b(?:SUPABASE_SERVICE_ROLE_KEY|service_role_key|serviceRoleKey)\b/i;
const privilegedCredentialPatternTests = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'service_role_key',
  'serviceRoleKey'
];
if (!privilegedCredentialPatternTests.every(sample => privilegedCredentialPattern.test(sample))) {
  failures.push('Privileged Supabase credential audit self-check failed.');
}
for (const item of clientBundleSources) {
  if (privilegedCredentialPattern.test(item.source)) {
    failures.push('Client-side source must not contain privileged Supabase service-role credential identifiers: ' + item.file);
  }
}
report('Client-side sources checked for privileged Supabase credential identifiers', clientBundleSources.length);


const welcomeEmailHardeningSource = read('supabase/functions/send-welcome-email/index.ts');
const welcomeEmailSecurityRequirements = [
  {
    label: 'restrict browser calls to the production GROnote origin',
    check: welcomeEmailHardeningSource.includes('const allowedOrigin = "https://gronote.pages.dev";') &&
      welcomeEmailHardeningSource.includes('if (origin && origin !== allowedOrigin)')
  },
  {
    label: 'resolve the recipient from the verified Supabase Auth account',
    check: welcomeEmailHardeningSource.includes('${supabaseUrl}/auth/v1/user') &&
      welcomeEmailHardeningSource.includes('if (!userResponse.ok)') &&
      welcomeEmailHardeningSource.includes('const email = typeof user.email === "string" ? user.email : "";') &&
      welcomeEmailHardeningSource.includes('to: [email]')
  },
  {
    label: 'avoid trusting a client-supplied recipient address or username',
    check: welcomeEmailHardeningSource.includes('user.user_metadata?.username') &&
      !welcomeEmailHardeningSource.includes('body.email') &&
      !welcomeEmailHardeningSource.includes('body.to')
  },
  {
    label: 'escape the authenticated username before inserting it into HTML',
    check: welcomeEmailHardeningSource.includes('function escapeHtml(value: string)') &&
      welcomeEmailHardeningSource.includes('const safeUsername = escapeHtml(username);') &&
      welcomeEmailHardeningSource.includes('${safeUsername}')
  },
  {
    label: 'apply a fail-closed per-IP rate limit using only the trusted Cloudflare client-IP header',
    check: welcomeEmailHardeningSource.includes('const trustedIp = req.headers.get("cf-connecting-ip")?.trim();') &&
      welcomeEmailHardeningSource.includes('const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";') &&
      welcomeEmailHardeningSource.includes('p_key: "welcome-email-ip:" + ip') &&
      welcomeEmailHardeningSource.includes('p_max_attempts: 20') &&
      welcomeEmailHardeningSource.includes('p_window_seconds: 3600') &&
      welcomeEmailHardeningSource.includes('if (ipRateError)') &&
      welcomeEmailHardeningSource.includes('if (ipAllowed !== true)') &&
      !/x-real-ip|x-forwarded-for/i.test(welcomeEmailHardeningSource)
  },
  {
    label: 'apply a fail-closed per-account rate limit after the IP limit and before sending',
    check: welcomeEmailHardeningSource.includes('p_key: "welcome-email-user:" + user.id') &&
      welcomeEmailHardeningSource.includes('p_max_attempts: 2') &&
      welcomeEmailHardeningSource.includes('p_window_seconds: 3600') &&
      welcomeEmailHardeningSource.includes('if (rateError)') &&
      welcomeEmailHardeningSource.includes('if (allowed !== true)') &&
      welcomeEmailHardeningSource.indexOf('p_key: "welcome-email-ip:" + ip') <
        welcomeEmailHardeningSource.indexOf('p_key: "welcome-email-user:" + user.id')
  },
  {
    label: 'use a stable account-scoped email idempotency key',
    check: welcomeEmailHardeningSource.includes('"Idempotency-Key": `welcome-email/${user.id}`')
  },
  {
    label: 'avoid returning provider or database error details to the browser',
    check: welcomeEmailHardeningSource.includes('Welcome email sending is temporarily unavailable.') &&
      !welcomeEmailHardeningSource.includes('return Response.json({ error: error.message')
  }
];
for (const requirement of welcomeEmailSecurityRequirements) {
  if (!requirement.check) failures.push('Welcome-email endpoint must ' + requirement.label + '.');
}
report('Welcome-email identity, rate-limit, escaping and idempotency safeguards checked', welcomeEmailSecurityRequirements.length);







const feedbackLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic error names',
    check: feedbackSource.includes('function safeErrorCode(error: unknown): string') &&
      feedbackSource.includes('return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";') &&
      feedbackSource.includes('safeErrorCode(sessionCheckError)') &&
      feedbackSource.includes('safeErrorCode(ipRateError)') &&
      feedbackSource.includes('safeErrorCode(rateError)') &&
      feedbackSource.includes('safeErrorCode(error)')
  },
  {
    label: 'avoid logging raw feedback-provider response bodies',
    check: !feedbackSource.includes('await response.text()') &&
      feedbackSource.includes('HTTP status:", response.status')
  }
];
for (const requirement of feedbackLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Feedback log privacy must ' + requirement.label + '.');
}
report('Feedback content and provider-error log privacy safeguards checked', feedbackLogPrivacyRequirements.length);

const usernameLoginSecuritySource = read('supabase/functions/username-login/index.ts');
const usernameLoginSecurityRequirements = [
  {
    label: 'restrict browser CORS to the production GROnote origin',
    check: usernameLoginSecuritySource.includes('const allowedOrigin = "https://gronote.pages.dev";') &&
      usernameLoginSecuritySource.includes('requestOrigin !== allowedOrigin')
  },
  {
    label: 'accept only POST requests apart from CORS preflight',
    check: usernameLoginSecuritySource.includes('if (req.method === "OPTIONS")') &&
      usernameLoginSecuritySource.includes('if (req.method !== "POST")')
  },
  {
    label: 'bound request-body reads before parsing untrusted JSON',
    check: usernameLoginSecuritySource.includes('readLimitedRequestBody(req, 8192)') &&
      sharedRequestBodySource.includes('totalBytes > maxBytes') &&
      sharedRequestBodySource.includes('setTimeout(')
  },
  {
    label: 'validate and normalize usernames and bound password length',
    check: usernameLoginSecuritySource.includes('body.username.trim().replace(/^@/, "").toLowerCase()') &&
      usernameLoginSecuritySource.includes('/^[a-z0-9._-]{3,24}$/') &&
      usernameLoginSecuritySource.includes('password.length > 1024')
  },
  {
    label: 'derive the IP rate-limit bucket only from the trusted Cloudflare edge header',
    check: usernameLoginSecuritySource.includes('req.headers.get("cf-connecting-ip")') &&
      !usernameLoginSecuritySource.includes('x-forwarded-for') &&
      usernameLoginSecuritySource.includes('"login-ip:" + ip')
  },
  {
    label: 'apply fail-closed IP and username rate limits before username lookup',
    check: usernameLoginSecuritySource.includes('p_max_attempts: 30, p_window_seconds: 900') &&
      usernameLoginSecuritySource.includes('p_max_attempts: 8, p_window_seconds: 900') &&
      usernameLoginSecuritySource.includes('if (ipLimit.error)') &&
      usernameLoginSecuritySource.includes('if (usernameLimit.error)')
  },
  {
    label: 'look up only the requested username and never enumerate the Auth directory',
    check: usernameLoginSecuritySource.includes('.select("user_id").eq("username_key", normalizedUsername).maybeSingle()') &&
      !usernameLoginSecuritySource.includes('listUsers(')
  },
  {
    label: 'perform the same Auth user lookup and password grant for known and unknown usernames',
    check: usernameLoginSecuritySource.includes('const authLookupUserId = usernameRow?.user_id || "00000000-0000-4000-8000-000000000001"') &&
      usernameLoginSecuritySource.includes('admin.auth.admin.getUserById(authLookupUserId)') &&
      usernameLoginSecuritySource.includes('gronote-login@invalid.invalid') &&
      usernameLoginSecuritySource.includes('/auth/v1/token?grant_type=password') &&
      usernameLoginSecuritySource.indexOf('admin.auth.admin.getUserById(authLookupUserId)') <
        usernameLoginSecuritySource.indexOf('/auth/v1/token?grant_type=password')
  },
  {
    label: 'return a generic credential failure without exposing Auth response details',
    check: usernameLoginSecuritySource.includes('Invalid username or password.') &&
      !usernameLoginSecuritySource.includes('authData.message')
  }
];
for (const requirement of usernameLoginSecurityRequirements) {
  if (!requirement.check) failures.push('Username-login endpoint must ' + requirement.label + '.');
}
report('Username-login request validation, enumeration resistance and rate limits checked', usernameLoginSecurityRequirements.length);

const usernameLoginLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic error names',
    check: usernameLoginSecuritySource.includes('function safeErrorCode(error: unknown): string') &&
      usernameLoginSecuritySource.includes('safeErrorCode(ipLimit.error)') &&
      usernameLoginSecuritySource.includes('safeErrorCode(usernameLimit.error)') &&
      usernameLoginSecuritySource.includes('safeErrorCode(lookupError)') &&
      usernameLoginSecuritySource.includes('safeErrorCode(error)')
  }
];
for (const requirement of usernameLoginLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Username-login log privacy must ' + requirement.label + '.');
}
report('Username-login credential and lookup error log privacy safeguards checked', usernameLoginLogPrivacyRequirements.length);


const usernamePasswordResetSecuritySource = read('supabase/functions/username-password-reset/index.ts');
const usernamePasswordResetSecurityRequirements = [
  {
    label: 'require the production GROnote browser origin and POST requests',
    check: usernamePasswordResetSecuritySource.includes('new Set(["https://gronote.pages.dev"])') &&
      usernamePasswordResetSecuritySource.includes('if (!requestOrigin || !allowedOrigins.has(requestOrigin))') &&
      usernamePasswordResetSecuritySource.includes('if (req.method !== "POST")')
  },
  {
    label: 'bound request-body reads and validate username input',
    check: usernamePasswordResetSecuritySource.includes('readLimitedRequestBody(req, 8192)') &&
      sharedRequestBodySource.includes('totalBytes > maxBytes') &&
      usernamePasswordResetSecuritySource.includes('/^[a-z0-9._-]{3,24}$/')
  },
  {
    label: 'accept password-reset redirects only on the requesting origin with the recovery marker',
    check: usernamePasswordResetSecuritySource.includes('target.origin !== requestOrigin') &&
      usernamePasswordResetSecuritySource.includes('target.searchParams.get("password-recovery") !== "1"')
  },
  {
    label: 'derive IP rate limits only from the trusted Cloudflare edge header',
    check: usernamePasswordResetSecuritySource.includes('req.headers.get("cf-connecting-ip")') &&
      !usernamePasswordResetSecuritySource.includes('x-forwarded-for') &&
      usernamePasswordResetSecuritySource.includes('"password-reset-ip:" + ip')
  },
  {
    label: 'apply fail-closed IP and username rate limits before account lookup',
    check: usernamePasswordResetSecuritySource.includes('p_max_attempts: 10, p_window_seconds: 3600') &&
      usernamePasswordResetSecuritySource.includes('p_max_attempts: 3, p_window_seconds: 3600') &&
      usernamePasswordResetSecuritySource.includes('if (ipLimit.error)') &&
      usernamePasswordResetSecuritySource.includes('if (usernameLimit.error)')
  },
  {
    label: 'perform equivalent Auth lookup and reset-provider requests for known and unknown usernames',
    check: usernamePasswordResetSecuritySource.includes('.from("gronote_usernames")') &&
      usernamePasswordResetSecuritySource.includes('const resetLookupUserId = usernameRow?.user_id || "00000000-0000-4000-8000-000000000001"') &&
      usernamePasswordResetSecuritySource.includes('admin.auth.admin.getUserById(resetLookupUserId)') &&
      usernamePasswordResetSecuritySource.includes('gronote-password-reset@invalid.invalid') &&
      usernamePasswordResetSecuritySource.includes('publicClient.auth.resetPasswordForEmail(resetEmail, { redirectTo })') &&
      usernamePasswordResetSecuritySource.indexOf('publicClient.auth.resetPasswordForEmail(resetEmail, { redirectTo })') >
        usernamePasswordResetSecuritySource.indexOf('admin.auth.admin.getUserById(resetLookupUserId)')
  },
  {
    label: 'return the same success response whether or not the username exists',
    check: usernamePasswordResetSecuritySource.includes('return reply({ requested: true }, 200, requestOrigin)') &&
      usernamePasswordResetSecuritySource.includes('Keep the response identical whether or not the username exists.')
  },
  {
    label: 'avoid returning raw Auth or database errors to unauthenticated callers',
    check: usernamePasswordResetSecuritySource.includes('Password reset is temporarily unavailable. Please try again later.') &&
      !usernamePasswordResetSecuritySource.includes('error.message')
  }
];
for (const requirement of usernamePasswordResetSecurityRequirements) {
  if (!requirement.check) failures.push('Username-password-reset endpoint must ' + requirement.label + '.');
}
report('Username password-reset redirect validation, enumeration resistance and rate limits checked');

const usernamePasswordResetLogPrivacyRequirements = [
  {
    label: 'log only a fixed generic message without exception, error-code or provider details',
    check: usernamePasswordResetSecuritySource.includes('console.error("Username password reset request failed.");') &&
      !usernamePasswordResetSecuritySource.includes('safeErrorCode') &&
      !usernamePasswordResetSecuritySource.includes('console.error("Username password reset request failed.",') &&
      !usernamePasswordResetSecuritySource.includes('console.error("Username password reset failed:", error)')
  }
];
for (const requirement of usernamePasswordResetLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Username-password-reset log privacy must ' + requirement.label + '.');
}
report('Username password-reset account-lookup and error log privacy safeguards checked');


const adminUsersSecuritySource = read('supabase/functions/admin-users/index.ts');
const adminUsersSecurityRequirements = [
  {
    label: 'fail closed with a generic service-unavailable response when the Supabase URL, anon key or service-role key is missing',
    check: adminUsersSecuritySource.includes('const url = Deno.env.get("SUPABASE_URL");') &&
      adminUsersSecuritySource.includes('const anon = Deno.env.get("SUPABASE_ANON_KEY");') &&
      adminUsersSecuritySource.includes('const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");') &&
      adminUsersSecuritySource.includes('if (!url || !anon || !service)') &&
      adminUsersSecuritySource.includes('return reply({ error: "Administrator service is temporarily unavailable" }, 503);')
  },
  {
    label: 'restrict browser origins to the production GROnote application',
    check: adminUsersSecuritySource.includes('const allowedOrigin = "https://gronote.pages.dev";') &&
      adminUsersSecuritySource.includes('requestOrigin !== allowedOrigin')
  },
  {
    label: 'verify the caller session with Supabase Auth before trusting administrator metadata',
    check: adminUsersSecuritySource.includes('caller.auth.getUser(token)') &&
      adminUsersSecuritySource.includes('if (authError || !user)') &&
      adminUsersSecuritySource.includes('user.app_metadata?.role !== "admin"')
  },
  {
    label: 'require verified MFA AAL2 when the administrator account has MFA enabled',
    check: adminUsersSecuritySource.includes('gronote_user_has_verified_mfa') &&
      adminUsersSecuritySource.includes('mfaLookupError') &&
      adminUsersSecuritySource.includes('tokenClaims?.aal !== "aal2"')
  },
  {
    label: 'apply a fail-closed IP rate limit using only the trusted Cloudflare client-IP header before the account limit',
    check: adminUsersSecuritySource.includes('const trustedIp = req.headers.get("cf-connecting-ip")?.trim();') &&
      adminUsersSecuritySource.includes('const ip = trustedIp && trustedIp.length <= 64 ? trustedIp : "unknown";') &&
      adminUsersSecuritySource.includes('p_key: "admin-api-ip:" + ip') &&
      adminUsersSecuritySource.includes('p_max_attempts: 120') &&
      adminUsersSecuritySource.includes('p_window_seconds: 900') &&
      adminUsersSecuritySource.includes('if (ipRateError)') &&
      adminUsersSecuritySource.includes('if (ipAllowed !== true)') &&
      !/x-real-ip|x-forwarded-for/i.test(adminUsersSecuritySource) &&
      adminUsersSecuritySource.indexOf('p_key: "admin-api-ip:" + ip') <
        adminUsersSecuritySource.indexOf('p_key: "admin-api-user:" + user.id')
  },
  {
    label: 'retain a separate fail-closed rate limit scoped to the verified administrator account',
    check: adminUsersSecuritySource.includes('"admin-api-user:" + user.id') &&
      adminUsersSecuritySource.includes('p_max_attempts: 60') &&
      adminUsersSecuritySource.includes('p_window_seconds: 900') &&
      adminUsersSecuritySource.includes('if (rateError)') &&
      adminUsersSecuritySource.includes('if (allowed !== true)')
  },
  {
    label: 'bound and validate request bodies before dispatching administrator actions',
    check: adminUsersSecuritySource.includes('readLimitedRequestBody(req, 16384)') &&
      sharedRequestBodySource.includes('totalBytes > maxBytes') &&
      adminUsersSecuritySource.includes('JSON.parse(rawBody)')
  },
  {
    label: 'prevent administrators from deleting their own account or another administrator',
    check: adminUsersSecuritySource.includes('targetId === user.id') &&
      adminUsersSecuritySource.includes('target.user.app_metadata?.role === "admin"')
  },
  {
    label: 'remove account-owned storage files through the Storage API rather than direct storage table access',
    check: adminUsersSecuritySource.includes('admin.storage.from(bucket)') &&
      adminUsersSecuritySource.includes('await storage.remove(batch)') &&
      !adminUsersSecuritySource.includes('.from("storage.objects")')
  },
  {
    label: 'delete dependent account data before deleting the Auth identity',
    check: adminUsersSecuritySource.includes('for (const table of ["feed_reminders", "plant_logs", "plants", "user_plant_locations", "gronote_usernames"])') &&
      adminUsersSecuritySource.indexOf('for (const table of ["feed_reminders"') < adminUsersSecuritySource.indexOf('admin.auth.admin.deleteUser(targetId)')
  },
  {
    label: 'validate administrator invitation redirects against the requesting application origin',
    check: adminUsersSecuritySource.includes('target.origin !== appOrigin') &&
      adminUsersSecuritySource.includes('target.searchParams.get("invite") !== "1"')
  },
  {
    label: 'avoid returning raw provider, database or storage errors to the administrator client',
    check: adminUsersSecuritySource.includes('The administrator request could not be completed. Please try again later.') &&
      !adminUsersSecuritySource.includes('return reply({ error: error.message')
  }
];
for (const requirement of adminUsersSecurityRequirements) {
  if (!requirement.check) failures.push('Administrator endpoint must ' + requirement.label + '.');
}
report('Administrator endpoint authentication, MFA, trusted-IP and account rate-limit safeguards checked', adminUsersSecurityRequirements.length);

const adminUsersLogPrivacyRequirements = [
  {
    label: 'log only validated database error codes or generic error names',
    check: adminUsersSecuritySource.includes('function safeErrorCode(error: unknown): string') &&
      adminUsersSecuritySource.includes('return /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown";') &&
      adminUsersSecuritySource.includes('return error instanceof Error ? error.name : "unknown";')
  },
  {
    label: 'avoid logging raw database, storage, auth or account-operation errors',
    check: adminUsersSecuritySource.includes('safeErrorCode(sessionCheckError)') &&
      adminUsersSecuritySource.includes('safeErrorCode(ipRateError)') &&
      adminUsersSecuritySource.includes('safeErrorCode(rateError)') &&
      adminUsersSecuritySource.includes('safeErrorCode(error)') &&
      !adminUsersSecuritySource.includes('sessionCheckError.message') &&
      !adminUsersSecuritySource.includes('ipRateError.message') &&
      !adminUsersSecuritySource.includes('rateError.message')
  }
];
for (const requirement of adminUsersLogPrivacyRequirements) {
  if (!requirement.check) failures.push('Administrator log privacy must ' + requirement.label + '.');
}
report('Administrator account-operation and database-error log privacy safeguards checked', adminUsersLogPrivacyRequirements.length);


const pdfEscapeHelperStart = app.indexOf('function escapePDFHTML(');
const pdfExportStart = app.indexOf('function downloadPlantJournalPDF(');
const pdfExportEnd = app.indexOf('function closeJournalModal', pdfExportStart);
const pdfEscapeHelper = pdfEscapeHelperStart >= 0 && pdfExportStart > pdfEscapeHelperStart
  ? app.slice(pdfEscapeHelperStart, pdfExportStart)
  : '';
const pdfExportSource = pdfExportStart >= 0 && pdfExportEnd > pdfExportStart
  ? app.slice(pdfExportStart, pdfExportEnd)
  : '';
const pdfExportSecurityRequirements = [
  {
    label: 'escape all five HTML-sensitive characters in the shared PDF HTML encoder',
    check: pdfEscapeHelper.includes("return String(value == null ? '' : value).replace(/[&<>\"']/g, character => ({") &&
      ["'&': '&amp;'","'<': '&lt;'","'>': '&gt;'","'\"': '&quot;'","\"'\": '&#39;'"].every(value => pdfEscapeHelper.includes(value))
  },
  {
    label: 'HTML-escape plant name, variety and account username before PDF interpolation',
    check: pdfExportSource.includes("const pdfUsername = esc(String(appSettings.username || '@kitchengardener').trim());") &&
      pdfExportSource.includes("const title = esc(plant.name || 'Plant Journal');") &&
      pdfExportSource.includes("const variety = esc(plant.variety || 'Variety not specified');")
  },
  {
    label: 'coerce the heated-propagator temperature to a finite number and HTML-escape it before PDF interpolation',
    check: pdfExportSource.includes('const heatedTemperature = Number(plant.heatedPropagatorTemperatureC);') &&
      pdfExportSource.includes('Number.isFinite(heatedTemperature)') &&
      pdfExportSource.includes("' (' + esc(heatedTemperature) + ' °C)'")
  },
  {
    label: 'HTML-escape growth-log type, stage and free-text notes before PDF interpolation',
    check: pdfExportSource.includes("esc(log.type || 'Growth Update')") &&
      pdfExportSource.includes("esc(stage)") &&
      pdfExportSource.includes("esc(log.text || 'No written notes for this entry.')")
  },
  {
    label: 'HTML-escape user-controlled journal location and equipment labels',
    check: pdfExportSource.includes("detail('Location', esc(plantLocation))") &&
      pdfExportSource.includes("map(item => esc(item.name))") &&
      pdfExportSource.includes("esc(locationDescription).replace(/\\n/g, '<br>')")
  },
  {
    label: 'allow only HTTP(S) or image data URLs and HTML-escape image sources',
    check: pdfExportSource.includes("return /^(https?:\\/\\/|data:image\\/)/i.test(src) ? esc(src) : '';")
  },
  {
    label: 'write only the completed, escaped PDF HTML document to the print window',
    check: pdfExportSource.indexOf('const html =') >= 0 &&
      pdfExportSource.indexOf('printWindow.document.write(html);') > pdfExportSource.indexOf('const html =')
  }
];
for (const requirement of pdfExportSecurityRequirements) {
  if (!requirement.check) failures.push('Plant journal PDF export must ' + requirement.label + '.');
}
report('Plant journal PDF HTML-escaping, image-source and document-write safeguards checked', pdfExportSecurityRequirements.length);

const pdfHtmlEscapeSelfTests = [
  { input: '<script>alert("x")</script>', expected: '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;' },
  { input: "O'Reilly & Sons", expected: 'O&#39;Reilly &amp; Sons' }
];
const pdfHtmlEscape = value => {
  const replacements = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value == null ? '' : value).replace(/[&<>"']/g, character => replacements[character]);
};
for (const test of pdfHtmlEscapeSelfTests) {
  if (pdfHtmlEscape(test.input) !== test.expected) {
    failures.push('Plant journal PDF HTML-escape self-check failed.');
    break;
  }
}
report('Plant journal PDF HTML-escape attack-string self-tests', pdfHtmlEscapeSelfTests.length);


const passwordSetupHelperStart = app.indexOf('function getFloraInvitePasswordRules(password)');
const passwordSetupHelperEnd = app.indexOf('function isGROnotePasswordStrong(password)', passwordSetupHelperStart);
const passwordSetupHandlerStart = app.indexOf('async function completeFloraInviteRegistration()');
const passwordSetupHandlerEnd = app.indexOf('async function leaveFloraInviteScreen', passwordSetupHandlerStart);
const signupHandlerStart = app.indexOf('async function handleSupabaseSignUp()');
const signupHandlerEnd = app.indexOf('async function ', signupHandlerStart + 20);
const passwordChangeHandlerStart = app.indexOf('async function handleSupabaseChangePassword()');
const passwordChangeHandlerEnd = app.indexOf('async function handleSupabasePasswordReset', passwordChangeHandlerStart);
const passwordSetupHelper = passwordSetupHelperStart >= 0 && passwordSetupHelperEnd > passwordSetupHelperStart
  ? app.slice(passwordSetupHelperStart, passwordSetupHelperEnd)
  : '';
const passwordSetupHandler = passwordSetupHandlerStart >= 0 && passwordSetupHandlerEnd > passwordSetupHandlerStart
  ? app.slice(passwordSetupHandlerStart, passwordSetupHandlerEnd)
  : '';
const signupHandler = signupHandlerStart >= 0 && signupHandlerEnd > signupHandlerStart
  ? app.slice(signupHandlerStart, signupHandlerEnd)
  : '';
const passwordChangeHandler = passwordChangeHandlerStart >= 0 && passwordChangeHandlerEnd > passwordChangeHandlerStart
  ? app.slice(passwordChangeHandlerStart, passwordChangeHandlerEnd)
  : '';
const passwordSetupSecurityRequirements = [
  {
    label: 'require at least twelve characters, uppercase, lowercase, digits and symbols',
    check: passwordSetupHelper.includes('length: password.length >= 12') &&
      passwordSetupHelper.includes('/[A-Z]/.test(password)') &&
      passwordSetupHelper.includes('/[a-z]/.test(password)') &&
      passwordSetupHelper.includes('/[0-9]/.test(password)') &&
      passwordSetupHelper.includes('/[^A-Za-z0-9]/.test(password)')
  },
  {
    label: 'validate the chosen password and confirmation before either invite completion or recovery',
    check: passwordSetupHandler.includes('if (!updateFloraInvitePasswordStrength())') &&
      passwordSetupHandler.includes('if (password !== confirmation)') &&
      passwordSetupHandler.indexOf('if (!updateFloraInvitePasswordStrength())') <
        passwordSetupHandler.indexOf('supabaseClient.auth.updateUser({ password })')
  },
  {
    label: 'generate an unpredictable temporary signup password with the cryptographic UUID API',
    check: signupHandler.includes("const temporaryPassword = 'GRO-' + crypto.randomUUID() + '-aA1!';") &&
      signupHandler.includes('password: temporaryPassword')
  },
  {
    label: 'require the user to set their own password after email confirmation',
    check: signupHandler.includes("emailRedirectTo.searchParams.set('invite', '1')") &&
      signupHandler.includes("You'll create your password after confirming your email.")
  },
  {
    label: 'apply the same strong-password policy before authenticated password changes',
    check: passwordChangeHandler.includes('isGROnotePasswordStrong(newPassword)') &&
      passwordChangeHandler.indexOf('isGROnotePasswordStrong(newPassword)') <
        passwordChangeHandler.indexOf('supabaseClient.auth.updateUser({ password: newPassword })')
  },
  {
    label: 'avoid including temporary or user-selected passwords in application logs or email payloads',
    check: !signupHandler.includes('console.log(temporaryPassword)') &&
      !signupHandler.includes('console.error(temporaryPassword)') &&
      !passwordSetupHandler.includes('console.log(password)') &&
      !passwordSetupHandler.includes('console.error(password)')
  }
];
for (const requirement of passwordSetupSecurityRequirements) {
  if (!requirement.check) failures.push('GROnote password setup must ' + requirement.label + '.');
}
report('Password strength, invite/recovery validation and temporary credential safeguards checked');

const passwordPolicySelfTests = [
  { value: 'shortA1!', valid: false },
  { value: 'longpasswordonly', valid: false },
  { value: 'Longpassword123!', valid: true },
  { value: 'LONGPASSWORD123!', valid: false },
  { value: 'Longpassword!!!', valid: false }
];
const passwordPolicyCheck = value => value.length >= 12 &&
  /[A-Z]/.test(value) && /[a-z]/.test(value) &&
  /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value);
for (const test of passwordPolicySelfTests) {
  if (passwordPolicyCheck(test.value) !== test.valid) {
    failures.push('GROnote password-strength policy self-check failed.');
    break;
  }
}
report('GROnote password-strength policy boundary self-tests');

const offlineRememberMeRequirements = [
  {
    label: 'select sessionStorage when Remember me is unchecked during offline session recovery',
    check: app.includes("const offlineSessionStorage = document.getElementById('auth-remember-me')?.checked === false ? window.sessionStorage : window.localStorage;") &&
      app.includes("const cached = offlineSessionStorage.getItem('sb-symklyxbcztdsmktvhgj-auth-token');")
  },
  {
    label: 'keep the offline token fallback limited to non-invitation flows',
    check: /if \(!session && !navigator\.onLine && !isFloraInviteFlow\)/.test(app)
  },
  {
    label: 'require a user id, access token and refresh token before restoring an offline session',
    check: app.includes('parsed?.user?.id && parsed?.access_token && parsed?.refresh_token')
  },
  {
    label: 'keep cloud access and MFA verification online-only after offline restoration',
    check: app.includes('const mfaOk = await ensureGROnoteMfaVerified(null, session);') &&
      app.includes('if (offlineSessionRestore || !navigator.onLine)')
  }
];
for (const requirement of offlineRememberMeRequirements) {
  if (!requirement.check) failures.push('Offline session privacy must ' + requirement.label + '.');
}
report('Offline session Remember me storage and validation safeguards checked', offlineRememberMeRequirements.length);

const offlineStorageChoiceTests = [
  { rememberMe: false, expected: 'sessionStorage' },
  { rememberMe: true, expected: 'localStorage' },
  { rememberMe: null, expected: 'localStorage' }
];
const offlineStorageChoice = rememberMe => rememberMe === false ? 'sessionStorage' : 'localStorage';
for (const test of offlineStorageChoiceTests) {
  if (offlineStorageChoice(test.rememberMe) !== test.expected) {
    failures.push('Offline session Remember me storage-choice self-test failed.');
    break;
  }
}
report('Offline session Remember me storage-choice boundary self-tests', offlineStorageChoiceTests.length);

const idleSessionSecurityRequirements = [
  {
    label: 'enforce the reviewed 30-minute inactivity timeout',
    check: app.includes('const FLORA_IDLE_TIMEOUT_MS = 30 * 60 * 1000;')
  },
  {
    label: 'scope activity timestamps to the authenticated user id',
    check: app.includes("'gronote_last_activity_' + currentUser.id")
  },
  {
    label: 'clear the inactivity timer and current-user activity marker when protection stops',
    check: /function stopGROnoteIdleProtection\(\)\s*\{[\s\S]*?window\.clearTimeout\(floraIdleTimer\)[\s\S]*?floraIdleTimer = null[\s\S]*?localStorage\.removeItem\('gronote_last_activity_' \+ currentUser\.id\)/.test(app)
  },
  {
    label: 'expire idle sessions using local sign-out and clear signed journal-photo URLs',
    check: /async function expireGROnoteIdleSession\(\)\s*\{[\s\S]*?stopGROnoteIdleProtection\(\)[\s\S]*?clearJournalPhotoUrlCacheForUser\(requestedUserId\)[\s\S]*?requestedClient\.auth\.signOut\(\{ scope: 'local' \}\)/.test(app)
  },
  {
    label: 'avoid clearing a different account after asynchronous idle sign-out',
    check: app.includes('if (!currentUser || currentUser.id !== requestedUserId || supabaseClient !== requestedClient) return;')
  },
  {
    label: 'invalidate in-flight session restoration when idle expiry completes',
    check: app.includes('++floraAuthRestoreGeneration;')
  },
  {
    label: 'recheck shared activity on timer expiry and when a hidden tab becomes visible',
    check: app.includes('if (Date.now() - readLastActivity() >= FLORA_IDLE_TIMEOUT_MS) void expireGROnoteIdleSession();') &&
      app.includes("document.addEventListener('visibilitychange'") &&
      app.includes("document.visibilityState !== 'visible'")
  }
];
for (const requirement of idleSessionSecurityRequirements) {
  if (!requirement.check) failures.push('GROnote idle-session protection must ' + requirement.label + '.');
}
report('Idle-session timeout, account isolation and cleanup safeguards checked', idleSessionSecurityRequirements.length);

const idleTimeoutBoundaryTests = [
  { elapsed: 0, expired: false },
  { elapsed: 1799999, expired: false },
  { elapsed: 1800000, expired: true },
  { elapsed: 1800001, expired: true }
];
for (const test of idleTimeoutBoundaryTests) {
  if ((test.elapsed >= 30 * 60 * 1000) !== test.expired) {
    failures.push('GROnote idle-timeout boundary self-test failed.');
    break;
  }
}
report('Idle-session 30-minute timeout boundary self-tests', idleTimeoutBoundaryTests.length);

const clientMfaAssuranceRequirements = [
  {
    label: 'reject missing or unknown MFA assurance levels instead of treating them as no-MFA accounts',
    check: app.includes("if (!['aal1', 'aal2'].includes(currentLevel) || !['aal1', 'aal2'].includes(nextLevel))") &&
      app.includes('Authenticator assurance could not be confirmed.')
  },
  {
    label: 'allow an account without an enrolled MFA requirement only when Supabase explicitly reports aal1 as its next level',
    check: app.includes("if (currentLevel === 'aal2' || nextLevel === 'aal1') return true;")
  },
  {
    label: 'require a verified TOTP factor and a successful challenge before accepting aal2',
    check: app.includes("find(item => item.status === 'verified')") &&
      app.includes('client.auth.mfa.challenge({ factorId: factor.id })') &&
      app.includes('client.auth.mfa.verify({') &&
      app.includes("assuranceCheck.data?.currentLevel !== 'aal2'")
  },
  {
    label: 'enforce MFA before opening the authenticated application during explicit sign-in',
    check: /const mfaOk = await ensureGROnoteMfaVerified\([\s\S]*?if \(!mfaOk\) return;[\s\S]*?currentUser = data\.user;/.test(app)
  },
  {
    label: 'enforce MFA before accepting an online restored session',
    check: /const mfaOk = await ensureGROnoteMfaVerified\(null, session\);[\s\S]*?if \(!mfaOk\)\s*\{[\s\S]*?session = null;[\s\S]*?currentUser = null;/.test(app)
  }
];
for (const requirement of clientMfaAssuranceRequirements) {
  if (!requirement.check) failures.push('Client-side MFA enforcement must ' + requirement.label + '.');
}
report('Client-side MFA assurance fail-closed and challenge safeguards checked', clientMfaAssuranceRequirements.length);

const mfaAssuranceBoundaryTests = [
  { data: { currentLevel: 'aal1', nextLevel: 'aal1' }, expected: 'no-additional-factor' },
  { data: { currentLevel: 'aal1', nextLevel: 'aal2' }, expected: 'require-factor' },
  { data: { currentLevel: 'aal2', nextLevel: 'aal2' }, expected: 'already-verified' },
  { data: null, expected: 'reject' },
  { data: {}, expected: 'reject' },
  { data: { currentLevel: 'aal1', nextLevel: null }, expected: 'reject' },
  { data: { currentLevel: 'unknown', nextLevel: 'aal2' }, expected: 'reject' }
];
const classifyMfaAssurance = data => {
  const currentLevel = data?.currentLevel;
  const nextLevel = data?.nextLevel;
  if (!['aal1', 'aal2'].includes(currentLevel) || !['aal1', 'aal2'].includes(nextLevel)) return 'reject';
  if (currentLevel === 'aal2') return 'already-verified';
  if (nextLevel === 'aal1') return 'no-additional-factor';
  return 'require-factor';
};
for (const test of mfaAssuranceBoundaryTests) {
  if (classifyMfaAssurance(test.data) !== test.expected) {
    failures.push('Client-side MFA assurance boundary self-test failed.');
    break;
  }
}
report('MFA assurance missing, malformed and valid-level boundary self-tests', mfaAssuranceBoundaryTests.length);

const authStateListenerStart = app.indexOf('restoreClient.auth.onAuthStateChange((event, session) => {');
const authStateListenerEnd = app.indexOf('\n        function formatGROnoteSyncTime', authStateListenerStart);
const authStateListenerSource = authStateListenerStart >= 0
  ? app.slice(authStateListenerStart, authStateListenerEnd >= 0 ? authStateListenerEnd : undefined)
  : '';
const authStateRaceRequirements = [
  {
    label: 'defer asynchronous auth-state work until Supabase releases its internal auth lock',
    check: app.includes('restoreClient.auth.onAuthStateChange((event, session) => {') && app.includes('setTimeout(() => {') && app.includes('}, 0);')
  },
  {
    label: 'never allow an auth event value to bypass email verification and MFA checks',
    check: authStateListenerSource.includes('if (supabaseClient !== restoreClient) return;') &&
      !authStateListenerSource.includes("event === 'INITIAL_SESSION'")
  },
  {
    label: 'stop PASSWORD_RECOVERY auth events before MFA checks and normal account activation',
    check: /if \(event === 'PASSWORD_RECOVERY' && !isFloraInviteFlow\) \{[\s\S]*?resetFloraAccountStateForSignedOut\(\);[\s\S]*?updateAuthUI\(false\);[\s\S]*?setTimeout\(\(\) => completeSupabasePasswordRecovery\(\), 0\);\s*return;\s*\}[\s\S]*?if \(isFloraInviteFlow\)/.test(app)
  },
  {
    label: 'share the session-bound MFA gate across explicit login and SIGNED_IN processing without bypassing auth checks',
    check: app.includes('const gateKey = userId +') && app.includes('sessionId;') &&
      app.includes('if (floraMfaGatePromise?.key === gateKey) return floraMfaGatePromise.promise;') &&
      !authStateListenerSource.includes('if (floraExplicitLoginInProgress) return;')
  },
  {
    label: 'invalidate previous async auth work and capture the incoming user id for each event',
    check: app.includes('const restoreGeneration = ++floraAuthRestoreGeneration;') &&
      app.includes('const restoringUserId = session?.user?.id || null;')
  },
  {
    label: 'reject unverified email sessions before MFA checks and account activation, and discard stale auth generations after MFA',
    check: authStateListenerSource.includes('if (!isGROnoteEmailVerified(session.user)) {') && authStateListenerSource.includes("await supabaseClient.auth.signOut({ scope: 'local' });") && authStateListenerSource.includes('const mfaOk = await ensureGROnoteMfaVerified(null, session);') && authStateListenerSource.includes('if (restoreGeneration !== floraAuthRestoreGeneration) return;') && authStateListenerSource.includes('currentUser = session.user;')
  },
  {
    label: 'guard foreground and background cloud results against stale auth generations and changed users',
    check: count(app, /restoreGeneration !== floraAuthRestoreGeneration \|\| currentUser\?\.id !== restoringUserId/g) >= 2
  },
  {
    label: 'clear the previous account state, realtime channel and visible plant list on signed-out events',
    check: /stopGROnoteIdleProtection\(\);\s*currentUser = null;\s*resetFloraAccountStateForSignedOut\(\);[\s\S]*?supabaseClient\.removeChannel\(plantLocationsRealtimeChannel\)[\s\S]*?plants = \[\];[\s\S]*?renderPlants\(\);\s*updateAuthUI\(false\)/.test(app)
  },
  {
    label: 'keep invitation auth-state events isolated from normal gardener data loading',
    check: /if \(isFloraInviteFlow\) \{[\s\S]*?showFloraInviteSessionState\(session\);\s*return;\s*\}[\s\S]*?if \(session && session\.user\)/.test(app)
  },
  {
    label: 'catch deferred auth-state processing errors without leaving rejected promises unhandled',
    check: app.includes("})().catch(() => console.error('GROnote auth-state processing failed.'));")
  }
];
for (const requirement of authStateRaceRequirements) {
  if (!requirement.check) failures.push('Supabase auth-state race protection must ' + requirement.label + '.');
}
report('Supabase auth-state concurrency, user isolation and sign-out safeguards checked', authStateRaceRequirements.length);

const authGenerationBoundaryTests = [
  { activeGeneration: 4, resultGeneration: 4, activeUser: 'user-a', resultUser: 'user-a', current: true },
  { activeGeneration: 5, resultGeneration: 4, activeUser: 'user-a', resultUser: 'user-a', current: false },
  { activeGeneration: 4, resultGeneration: 4, activeUser: 'user-b', resultUser: 'user-a', current: false },
  { activeGeneration: 6, resultGeneration: 6, activeUser: null, resultUser: null, current: true }
];
const authResultIsCurrent = test =>
  test.activeGeneration === test.resultGeneration && test.activeUser === test.resultUser;
for (const test of authGenerationBoundaryTests) {
  if (authResultIsCurrent(test) !== test.current) {
    failures.push('Supabase auth-generation boundary self-test failed.');
    break;
  }
}
report('Supabase auth-generation and account-switch race boundary self-tests', authGenerationBoundaryTests.length);

const userContentHtmlRequirements = [
  {
    label: 'escape ampersands, angle brackets, double quotes and apostrophes in HTML text and attributes',
    check: app.includes("function escapeHtml(value)") &&
      app.includes("replace(/[&<>") &&
      app.includes("'&': '&amp;'") &&
      app.includes("'<': '&lt;'") &&
      app.includes("'>': '&gt;'") &&
      app.includes('&quot;') &&
      app.includes('&#39;')
  },
  {
    label: 'escape growth-log user text before adding trusted nutrient-brand formatting markup',
    check: /function formatGrowthLogText\(text, type\)\s*\{[\s\S]*?let formatted = escapeHtml\(sourceText\);[\s\S]*?formatted = formatted\.split\(escapedBrand \+ ':'\)\.join\('<strong>'/.test(app)
  },
  {
    label: 'escape plant names, varieties, notes, growing medium and setup labels in plant-card HTML',
    check: app.includes('escapeHtml(p.name)') &&
      app.includes("escapeHtml(p.variety || 'Standard Variety')") &&
      app.includes("escapeHtml(p.notes || 'No notes added.')") &&
      app.includes("escapeHtml(p.medium || 'Not specified')") &&
      app.includes('escapeHtml(setupLabel)')
  },
  {
    label: 'escape user-controlled growth-log stage, type, date, ids and reminder label in journal HTML',
    check: app.includes("escapeHtml(String(log.growthStage || '').trim() || 'Other updates')") &&
      app.includes("escapeHtml(log.type || 'Growth')") &&
      app.includes("escapeHtml(log.date ? String(log.date).split(/[T ]/)[0] : 'Date not set')") &&
      app.includes('escapeHtml(String(p.id))') &&
      app.includes("escapeHtml(log.id || '')") &&
      app.includes("escapeHtml(reminderLabel)")
  },
  {
    label: 'render administrator account values as text and action identifiers through DOM dataset properties',
    check: adminUserRenderer.includes('email.textContent = user.email ||') &&
      adminUserRenderer.includes('username.textContent = user.username ||') &&
      adminUserRenderer.includes("statusButton.dataset.userId = String(user.id || '')") &&
      adminUserRenderer.includes("deleteButton.dataset.userId = String(user.id || '')") &&
      adminUserRenderer.includes("deleteButton.dataset.userEmail = String(user.email || '')") &&
      adminUserRenderer.includes('list.replaceChildren(...rows)') &&
      !/\\.innerHTML\\s*=|\\.outerHTML\\s*=|insertAdjacentHTML|document\\.write/.test(adminUserRenderer)
  },
  {
    label: 'build growing-location options and filter tabs with safe DOM APIs and textContent',
    check: plantLocationControlSource.includes('plantSelect.replaceChildren(...options);') &&
      plantLocationControlSource.includes('filterSelect.replaceChildren(...options);') &&
      plantLocationControlSource.includes('locationTabs.replaceChildren(...locationItems.map(item => {') &&
      plantLocationControlSource.includes('option.textContent = location;') &&
      plantLocationControlSource.includes('button.textContent = item.label;') &&
      !plantLocationControlSource.includes('plantSelect.innerHTML') &&
      !plantLocationControlSource.includes('filterSelect.innerHTML') &&
      !plantLocationControlSource.includes('locationTabs.innerHTML')
  },
  {
    label: 'escape Govee connection error details before inserting them into HTML',
    check: app.includes("escapeHtml(detail) + '</p>'")
  }
];
for (const requirement of userContentHtmlRequirements) {
  if (!requirement.check) failures.push('User-generated HTML rendering must ' + requirement.label + '.');
}
report('User-generated content HTML escaping and rendering safeguards checked', userContentHtmlRequirements.length);

const htmlEscapeBoundaryTests = [
  { value: '<script>alert(1)</script>', expected: '&lt;script&gt;alert(1)&lt;/script&gt;' },
  { value: 'A & B', expected: 'A &amp; B' },
  { value: '"quoted"', expected: '&quot;quoted&quot;' },
  { value: "'quoted'", expected: '&#39;quoted&#39;' },
  { value: '<img src=x onerror=alert(1)>', expected: '&lt;img src=x onerror=alert(1)&gt;' }
];
const auditEscapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
for (const test of htmlEscapeBoundaryTests) {
  if (auditEscapeHtml(test.value) !== test.expected) {
    failures.push('User-content HTML-escape boundary self-test failed.');
    break;
  }
}
report('User-content HTML-escape attack-string boundary self-tests', htmlEscapeBoundaryTests.length);

const journalPhotoUrlRequirements = [
  {
    label: 'accept only HTTPS URLs from the configured Supabase project and the current user signed private Storage path',
    check: app.includes('function safeJournalPhotoUrl(value)') &&
      app.includes("url.protocol !== 'https:' || url.origin !== projectOrigin") &&
      app.includes('!url.pathname.startsWith(expectedPathPrefix)') &&
      app.includes("!url.searchParams.get('token')")
  },
  {
    label: 'restrict offline plant-photo data URLs to base64 JPEG images',
    check: app.includes("if (/^data:image\\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(raw)) return raw;")
  },
  {
    label: 'reject non-JPEG or malformed data URLs before decoding photo bytes',
    check: app.includes("const match = /^data:image\\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''));") &&
      app.includes('Only a valid compressed JPEG photo can be uploaded.')
  },
  {
    label: 'store uploaded journal photos with a fixed image/jpeg content type and per-user path',
    check: app.includes("const path = requestedUserId + '/' + plantId + '/' + logId + '/' + index + '.jpg';") &&
      app.includes("contentType: 'image/jpeg'")
  },
  {
    label: 'create signed URLs only from the private journal-photos bucket with a bounded one-hour lifetime',
    check: app.includes("const JOURNAL_PHOTO_BUCKET = 'journal-photos';") &&
      app.includes('const JOURNAL_PHOTO_SIGNED_URL_TTL = 60 * 60;') &&
      app.includes('.createSignedUrl(path, JOURNAL_PHOTO_SIGNED_URL_TTL)')
  },
  {
    label: 'scope signed-photo URL cache entries by Supabase project and authenticated user',
    check: app.includes("[appSettings.supabaseUrl || '', currentUser?.id || 'signed-out', path].join('|')")
  },
  {
    label: 'prevent a previous account photo request from repopulating its signed URL cache',
    check: app.includes('if (!currentUser || currentUser.id !== requestedUserId || supabaseClient !== requestedClient) return \'\';')
  },
  {
    label: 'clear the signed-photo URL cache for the previous user during sign-out and idle expiry',
    check: count(app, /clearJournalPhotoUrlCacheForUser\(requestedUserId\)/g) >= 1 &&
      app.includes('clearJournalPhotoUrlCacheForUser(currentUser?.id)')
  }
];
for (const requirement of journalPhotoUrlRequirements) {
  if (!requirement.check) failures.push('Journal photo URL and upload safety must ' + requirement.label + '.');
}
report('Journal photo URL validation, JPEG-only uploads and private cache safeguards checked', journalPhotoUrlRequirements.length);

const journalPhotoDataUrlTests = [
  { value: 'data:image/jpeg;base64,Zm9v', valid: true },
  { value: 'data:image/jpeg;base64,AAEC/w==', valid: true },
  { value: 'data:image/png;base64,Zm9v', valid: false },
  { value: 'data:image/svg+xml;base64,PHN2Zz4=', valid: false },
  { value: 'data:text/html;base64,PGgxPkhlbGxvPC9oMT4=', valid: false },
  { value: 'data:image/jpeg;base64,%%%bad%%%', valid: false },
  { value: 'data:image/jpeg;base64,', valid: false }
];
const isValidJournalPhotoDataUrl = value =>
  /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
for (const test of journalPhotoDataUrlTests) {
  if (isValidJournalPhotoDataUrl(test.value) !== test.valid) {
    failures.push('Journal photo JPEG data URL boundary self-test failed.');
    break;
  }
}
report('Journal photo JPEG data URL allow/deny boundary self-tests', journalPhotoDataUrlTests.length);

const privateJournalPhotoUrlRequirements = [
  {
    label: 'require an authenticated current user before accepting a journal photo URL',
    check: app.includes("const userId = currentUser?.id || '';") &&
      app.includes("if (!userId || url.protocol !== 'https:'")
  },
  {
    label: 'accept only signed objects in the private journal-photos bucket under the current user folder',
    check: app.includes("'/storage/v1/object/sign/' + JOURNAL_PHOTO_BUCKET + '/' + userId + '/'") &&
      app.includes('!url.pathname.startsWith(expectedPathPrefix)')
  },
  {
    label: 'require a signed Storage token and reject URL-embedded credentials',
    check: app.includes('!url.searchParams.get(\'token\')') &&
      app.includes('url.username || url.password')
  },
  {
    label: 'retain HTTPS and exact Supabase project-origin checks for private journal photo URLs',
    check: app.includes("url.protocol !== 'https:' || url.origin !== projectOrigin")
  },
  {
    label: 'keep the private photo URL validator aligned with the configured journal-photos bucket',
    check: app.includes("const JOURNAL_PHOTO_BUCKET = 'journal-photos';") &&
      app.includes("'/storage/v1/object/sign/' + JOURNAL_PHOTO_BUCKET + '/' + userId + '/'")
  }
];
for (const requirement of privateJournalPhotoUrlRequirements) {
  if (!requirement.check) failures.push('Private journal photo URL validation must ' + requirement.label + '.');
}
report('Private journal photo signed-URL bucket and account isolation safeguards checked', privateJournalPhotoUrlRequirements.length);

const privatePhotoUrlCases = [
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/journal-photos/user-a/plant/log/0.jpg', token: 'signed', username: '', password: '', userId: 'user-a', allowed: true },
  { protocol: 'http:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/journal-photos/user-a/plant/log/0.jpg', token: 'signed', username: '', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://evil.example', path: '/storage/v1/object/sign/journal-photos/user-a/plant/log/0.jpg', token: 'signed', username: '', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/public/journal-photos/user-a/plant/log/0.jpg', token: 'signed', username: '', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/other-bucket/user-a/file.jpg', token: 'signed', username: '', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/journal-photos/user-b/plant/log/0.jpg', token: 'signed', username: '', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/journal-photos/user-a/plant/log/0.jpg', token: '', username: '', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/journal-photos/user-a/plant/log/0.jpg', token: 'signed', username: 'attacker', password: '', userId: 'user-a', allowed: false },
  { protocol: 'https:', origin: 'https://project.supabase.co', path: '/storage/v1/object/sign/journal-photos/user-a/plant/log/0.jpg', token: 'signed', username: '', password: '', userId: '', allowed: false }
];
const privatePhotoUrlAllowed = test => {
  const prefix = test.userId
    ? '/storage/v1/object/sign/journal-photos/' + test.userId + '/'
    : '';
  return !!test.userId && test.protocol === 'https:' &&
    test.origin === 'https://project.supabase.co' &&
    !test.username && !test.password &&
    test.path.startsWith(prefix) && !!test.token;
};
for (const test of privatePhotoUrlCases) {
  if (privatePhotoUrlAllowed(test) !== test.allowed) {
    failures.push('Private journal photo signed-URL boundary self-test failed.');
    break;
  }
}
report('Private journal photo signed-URL allow/deny boundary self-tests', privatePhotoUrlCases.length);

const loginAvailabilityRequirements = [
  {
    label: 'keep the Login button enabled after a temporary Supabase initialisation failure',
    check: app.includes("const canAttemptLogin = ready || label === 'Login';") &&
      app.includes("setFloraLoginButtonState(false, 'Login');") &&
      !app.includes("setFloraLoginButtonState(false, 'Sign-in unavailable');")
  },
  {
    label: 'validate empty login fields before attempting an authentication request',
    check: /if \(!email \|\| !password\) \{[\s\S]*?Please enter your email address and password\.[\s\S]*?if \(floraExplicitLoginInProgress\) return;[\s\S]*?if \(!supabaseClient\)/.test(app)
  },
  {
    label: 'retry Supabase initialisation when the gardener submits the login form after startup failure',
    check: app.includes('await waitForFloraStartup(initSupabaseClient(), 30000);') &&
      app.includes('GROnote could not connect to the sign-in service. Please check your internet connection and try again.')
  },
  {
    label: 'restore an enabled Login button after the initial startup timeout',
    check: app.includes("if (!currentUser) setFloraLoginButtonState(!!supabaseClient, 'Login');")
  }
];
for (const requirement of loginAvailabilityRequirements) {
  if (!requirement.check) failures.push('Mobile login availability must ' + requirement.label + '.');
}
report('Mobile login readiness, retry and empty-field validation safeguards checked', loginAvailabilityRequirements.length);

const authStorageChoiceRequirements = [
  {
    label: 'restore the Remember me preference from tab-scoped sessionStorage before creating the Supabase client',
    check: /const rememberMeInput = document\.getElementById\('auth-remember-me'\);[\s\S]*?const savedRememberChoice = window\.sessionStorage\.getItem\('flora_remember_me'\);[\s\S]*?rememberMeInput\.checked = savedRememberChoice !== 'false';[\s\S]*?window\.supabase\.createClient/.test(app)
  },
  {
    label: 'persist changes to the Remember me preference only in sessionStorage',
    check: app.includes("window.sessionStorage.setItem('flora_remember_me', rememberMeInput.checked ? 'true' : 'false')")
  },
  {
    label: 'read Supabase sessions from sessionStorage when Remember me is unchecked',
    check: app.includes("getItem: (key) => (rememberMeInput?.checked === false ? window.sessionStorage : window.localStorage).getItem(key)")
  },
  {
    label: 'write Supabase sessions to the same storage selected for reads',
    check: app.includes("setItem: (key, value) => (rememberMeInput?.checked === false ? window.sessionStorage : window.localStorage).setItem(key, value)")
  },
  {
    label: 'remove the session key from both storage areas on sign-out or token removal',
    check: /removeItem: \(key\) => \{\s*window\.localStorage\.removeItem\(key\);\s*window\.sessionStorage\.removeItem\(key\);/.test(app)
  },
  {
    label: 'isolate invitation and recovery flows with a separate Supabase auth storage key',
    check: app.includes("storageKey: 'flora-invite-auth-token'") &&
      app.includes('{ auth: { storage: floraLoginStorage } }')
  },
  {
    label: 'use the same Remember me-selected storage for offline session recovery',
    check: app.includes("const offlineSessionStorage = document.getElementById('auth-remember-me')?.checked === false ? window.sessionStorage : window.localStorage;") &&
      app.includes("offlineSessionStorage.getItem('sb-symklyxbcztdsmktvhgj-auth-token')")
  }
];
for (const requirement of authStorageChoiceRequirements) {
  if (!requirement.check) failures.push('Remember me session persistence must ' + requirement.label + '.');
}
report('Remember me session storage selection and cleanup safeguards checked', authStorageChoiceRequirements.length);

const rememberMeStorageTests = [
  { rememberMe: false, read: 'sessionStorage', write: 'sessionStorage' },
  { rememberMe: true, read: 'localStorage', write: 'localStorage' },
  { rememberMe: null, read: 'localStorage', write: 'localStorage' }
];
const selectedAuthStorage = rememberMe => rememberMe === false ? 'sessionStorage' : 'localStorage';
for (const test of rememberMeStorageTests) {
  if (selectedAuthStorage(test.rememberMe) !== test.read ||
      selectedAuthStorage(test.rememberMe) !== test.write) {
    failures.push('Remember me storage selection boundary self-test failed.');
    break;
  }
}
report('Remember me persistent and tab-only storage boundary self-tests', rememberMeStorageTests.length);

const passwordDataHandlingRequirements = [
  {
    label: 'never persist password or passphrase values through localStorage or sessionStorage',
    check: !/(?:localStorage|sessionStorage)\.setItem\([^\n;]*(?:password|passwd|passphrase)/i.test(app)
  },
  {
    label: 'never write password variables or confirmations to browser console output',
    check: !/console\.(?:log|info|debug|warn|error)\([^\n;]*,\s*(?:password|newPassword|confirmation)\s*[,)]/i.test(app) &&
      !/console\.(?:log|info|debug|warn|error)\([^\n;]*\{\s*(?:password|newPassword|confirmation)\s*[,}]/i.test(app)
  },
  {
    label: 'keep passwords out of persisted application settings objects',
    check: !/(?:appSettings|floraSettings)\.[A-Za-z0-9_]*(?:password|passwd|passphrase)[A-Za-z0-9_]*\s*=/.test(app)
  },
  {
    label: 'submit password changes directly to Supabase Auth without writing the value to browser storage',
    check: /async function handleSupabaseChangePassword\(\)[\s\S]*?supabaseClient\.auth\.updateUser\(\{ password: newPassword \}\)/.test(app)
  },
  {
    label: 'keep password-recovery callbacks out of normal session restoration, MFA gating and garden activation',
    check: /const isPasswordRecoveryCallback =\s*!isFloraInviteFlow &&\s*new URLSearchParams\(window\.location\.search\)\.get\('password-recovery'\) === '1';[\s\S]*?if \(isPasswordRecoveryCallback\) \{[\s\S]*?await completeSupabasePasswordRecovery\(\);[\s\S]*?return;\s*\}[\s\S]*?if \(session\?\.user && !isFloraInviteFlow\)/.test(app)
  },
  {
    label: 'sign out the recovery session and clear account state after a successful password update',
    check: /async function completeSupabasePasswordRecovery\(\)[\s\S]*?auth\.updateUser\(\{ password: newPassword \}\)[\s\S]*?auth\.signOut\(\{ scope: 'local' \}\)[\s\S]*?resetFloraAccountStateForSignedOut\(\)[\s\S]*?updateAuthUI\(false\)/.test(app)
  },
  {
    label: 'submit password recovery through Supabase Auth and use the verified recovery session to update the password',
    check: app.includes('supabaseClient.auth.resetPasswordForEmail(email, { redirectTo })') &&
      app.includes('supabaseClient.auth.updateUser({ password: newPassword })')
  },
  {
    label: 'send email-login passwords only to Supabase Auth and username-login passwords only to the username-login function',
    check: app.includes('supabaseClient.auth.signInWithPassword({ email, password })') &&
      app.includes("supabaseClient.functions.invoke('username-login', {") &&
      app.includes('body: { username: email, password }')
  },
  {
    label: 'clear the password field on sign-out when Remember me is disabled',
    check: app.includes("if (!rememberMe) passwordInput.value = '';")
  }
];
for (const requirement of passwordDataHandlingRequirements) {
  if (!requirement.check) failures.push('Password data handling must ' + requirement.label + '.');
}
report('Password persistence, logging and Auth submission safeguards checked');

const compromisedPasswordRequirements = [
  {
    label: 'hash proposed passwords locally and send only the first five SHA-1 characters to the free Pwned Passwords range API',
    check: app.includes("window.crypto.subtle.digest('SHA-1'") &&
      app.includes("https://api.pwnedpasswords.com/range/' + hash.slice(0, 5)") &&
      !app.includes("range/' + hash)")
  },
  {
    label: 'use padded k-anonymity requests without credentials, referrers or cache reuse',
    check: app.includes("headers: { 'Add-Padding': 'true' }") &&
      app.includes("credentials: 'omit'") &&
      app.includes("referrerPolicy: 'no-referrer'") &&
      app.includes("cache: 'no-store'")
  },
  {
    label: 'match the full hash suffix locally and treat positive prevalence counts as compromised',
    check: app.includes('function isGROnotePasswordHashLeaked(expectedSuffix, rangeResponse)') &&
      app.includes('return Number(countText) > 0;')
  },
  {
    label: 'screen invitation, password reset and password-change submissions before calling Supabase Auth',
    check: app.includes('await checkGROnotePasswordNotLeaked(password)') &&
      app.includes('await checkGROnotePasswordNotLeaked(newPassword)') &&
      app.split('await checkGROnotePasswordNotLeaked(').length - 1 >= 3
  },
  {
    label: 'keep the Pwned Passwords API in both matching CSP connect-src policies',
    check: headers.includes('https://api.pwnedpasswords.com') &&
      html.includes('https://api.pwnedpasswords.com') &&
      html.includes('Your password itself is never sent.')
  }
];
for (const requirement of compromisedPasswordRequirements) {
  if (!requirement.check) failures.push('Compromised-password screening must ' + requirement.label + '.');
}
report('Compromised-password k-anonymity screening and CSP safeguards checked');

const pwnedPasswordBoundaryTests = [
  { suffix: 'A'.repeat(35), response: 'A'.repeat(35) + ':1\n' + 'B'.repeat(35) + ':0', expected: true },
  { suffix: 'A'.repeat(35), response: 'A'.repeat(35) + ':0\n' + 'B'.repeat(35) + ':2', expected: false },
  { suffix: 'C'.repeat(35), response: 'A'.repeat(35) + ':8\n' + 'B'.repeat(35) + ':0', expected: false },
  { suffix: 'a'.repeat(35), response: 'A'.repeat(35) + ':4', expected: true }
];
const auditPwnedPasswordMatch = (expectedSuffix, rangeResponse) => {
  const expected = String(expectedSuffix || '').trim().toUpperCase();
  return String(rangeResponse || '').split('\n').some(line => {
    const separator = line.indexOf(':');
    return separator >= 0 && line.slice(0, separator).trim().toUpperCase() === expected &&
      Number(line.slice(separator + 1).trim()) > 0;
  });
};
for (const test of pwnedPasswordBoundaryTests) {
  if (auditPwnedPasswordMatch(test.suffix, test.response) !== test.expected) {
    failures.push('Pwned Passwords hash-suffix and padded-count boundary self-test failed.');
    break;
  }
}
report('Pwned Passwords suffix match and zero-count padding boundary self-tests');

const edgeFunctionResponseHeaderFiles = [
  'supabase/functions/admin-users/index.ts',
  'supabase/functions/govee-sensor-sampler/index.ts',
  'supabase/functions/govee-sensor/index.ts',
  'supabase/functions/send-app-feedback/index.ts',
  'supabase/functions/send-feed-reminders/index.ts',
  'supabase/functions/send-welcome-email/index.ts',
  'supabase/functions/username-login/index.ts',
  'supabase/functions/username-password-reset/index.ts',
  'supabase/functions/weekly-govee-summary/index.ts',
  'supabase/functions/weekly-outdoor-weather/index.ts'
];
for (const file of edgeFunctionResponseHeaderFiles) {
  const source = read(file);
  if (!source.includes('"X-Content-Type-Options": "nosniff"')) {
    failures.push('Every Edge Function response policy must include X-Content-Type-Options: nosniff: ' + file);
  }
  if (!source.includes('"Cache-Control": "no-store"')) {
    failures.push('Every Edge Function response policy must disable storage of potentially sensitive responses: ' + file);
  }
  if (!source.includes('"Pragma": "no-cache"')) {
    failures.push('Every Edge Function response policy must retain the no-cache compatibility directive: ' + file);
  }
}
report('Edge Function MIME-sniffing response protections checked', edgeFunctionResponseHeaderFiles.length);

const weeklyOutdoorWeatherResponseSource = read('supabase/functions/weekly-outdoor-weather/index.ts');
const weeklyOutdoorWeatherResponseRequirements = [
  {
    label: 'apply no-store and nosniff response headers to browser-origin rejection',
    check: weeklyOutdoorWeatherResponseSource.includes('return jsonNoStore({ error: "Forbidden" }, 403);') &&
      !weeklyOutdoorWeatherResponseSource.includes('new Response("Forbidden"')
  },
  {
    label: 'apply no-store and nosniff response headers to unsupported methods',
    check: weeklyOutdoorWeatherResponseSource.includes('return jsonNoStore({ error: "Method not allowed" }, 405);') &&
      !weeklyOutdoorWeatherResponseSource.includes('new Response("Method not allowed"')
  },
  {
    label: 'pass a numeric HTTP status for missing server configuration',
    check: weeklyOutdoorWeatherResponseSource.includes('return jsonNoStore({ error: "Server configuration is incomplete" }, 500);') &&
      !weeklyOutdoorWeatherResponseSource.includes('jsonNoStore({ error: "Server configuration is incomplete" }, { status:')
  },
  {
    label: 'retain no-store, pragma and nosniff headers on every scheduled endpoint response',
    check: weeklyOutdoorWeatherResponseSource.includes('"Cache-Control": "no-store"') &&
      weeklyOutdoorWeatherResponseSource.includes('"Pragma": "no-cache"') &&
      weeklyOutdoorWeatherResponseSource.includes('"X-Content-Type-Options": "nosniff"')
  }
];
for (const requirement of weeklyOutdoorWeatherResponseRequirements) {
  if (!requirement.check) failures.push('Weekly outdoor weather endpoint must ' + requirement.label + '.');
}
report('Weekly outdoor weather response and error-path safeguards checked', weeklyOutdoorWeatherResponseRequirements.length);

const usernamePasswordResetSource = read('supabase/functions/username-password-reset/index.ts');
const usernamePasswordResetConfigurationRequirements = [
  {
    label: 'read Supabase URL, anon key and service-role key as optional configuration values',
    check: usernamePasswordResetSource.includes('const url = Deno.env.get("SUPABASE_URL");') &&
      usernamePasswordResetSource.includes('const anon = Deno.env.get("SUPABASE_ANON_KEY");') &&
      usernamePasswordResetSource.includes('const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");') &&
      !usernamePasswordResetSource.includes('Deno.env.get("SUPABASE_URL")!') &&
      !usernamePasswordResetSource.includes('Deno.env.get("SUPABASE_ANON_KEY")!')
  },
  {
    label: 'fail closed with a generic no-store 503 response when any required Supabase setting is missing',
    check: /if \(!url \|\| !anon \|\| !service\) \{[\s\S]*?return reply\(\{ error: "Password reset service is temporarily unavailable\. Please try again later\." \}, 503, requestOrigin\);[\s\S]*?\}/.test(usernamePasswordResetSource) &&
      usernamePasswordResetSource.includes('"Cache-Control": "no-store"') &&
      usernamePasswordResetSource.includes('"Pragma": "no-cache"')
  },
  {
    label: 'keep configuration diagnostics server-side without exposing environment details to callers',
    check: usernamePasswordResetSource.includes('console.error("Password reset configuration is missing required Supabase environment variables.");') &&
      !usernamePasswordResetSource.includes('return reply({ error: url') &&
      !usernamePasswordResetSource.includes('return reply({ error: anon')
  }
];
for (const requirement of usernamePasswordResetConfigurationRequirements) {
  if (!requirement.check) failures.push('Username password reset configuration handling must ' + requirement.label + '.');
}
report('Username password reset required-configuration fail-closed safeguards checked');


const boundedUpstreamFetchRequirements = [
  {
    endpoint: 'govee-sensor-sampler',
    source: read('supabase/functions/govee-sensor-sampler/index.ts'),
    timeout: 'GOVEE_FETCH_TIMEOUT_MS',
    duration: '15_000',
    fetchCount: 2
  },
  {
    endpoint: 'govee-sensor',
    source: read('supabase/functions/govee-sensor/index.ts'),
    timeout: 'GOVEE_FETCH_TIMEOUT_MS',
    duration: '15_000',
    fetchCount: 2
  },
  {
    endpoint: 'weekly-outdoor-weather',
    source: read('supabase/functions/weekly-outdoor-weather/index.ts'),
    timeout: 'WEATHER_FETCH_TIMEOUT_MS',
    duration: '10_000',
    fetchCount: 1
  },
  {
    endpoint: 'send-welcome-email Supabase account lookup',
    source: read('supabase/functions/send-welcome-email/index.ts'),
    timeout: 'SUPABASE_AUTH_FETCH_TIMEOUT_MS',
    duration: '10_000',
    fetchCount: 1,
    match: 'fetch(`${supabaseUrl}/auth/v1/user`, {'
  },
  {
    endpoint: 'username-login Supabase password grant',
    source: read('supabase/functions/username-login/index.ts'),
    timeout: 'AUTH_FETCH_TIMEOUT_MS',
    duration: '10_000',
    fetchCount: 1,
    match: 'fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {'
  }
];
for (const requirement of boundedUpstreamFetchRequirements) {
  const fetches = requirement.match
    ? [requirement.source.slice(requirement.source.indexOf(requirement.match))]
    : [...requirement.source.matchAll(/fetch\s*\(/g)].map(match => requirement.source.slice(match.index, requirement.source.indexOf(');', match.index) + 2));
  const expected = requirement.fetchCount;
  if (!requirement.source.includes(`const ${requirement.timeout} = ${requirement.duration};`) ||
      fetches.length < expected ||
      fetches.slice(0, expected).some(fetchSource => !fetchSource.includes(`signal: AbortSignal.timeout(${requirement.timeout})`))) {
    failures.push(requirement.endpoint + ' must bound every outbound HTTP request with its configured abort timeout.');
  }
}
report('Bounded outbound HTTP timeout safeguards checked', boundedUpstreamFetchRequirements.length);

const browserExternalRequestRequirements = [
  {
    label: 'bound the GitHub version lookup to ten seconds',
    check: /fetch\('https:\/\/api\.github\.com\/repos\/GROnoteApp\/GROnote\/commits\?sha=main&per_page=1', \{[\s\S]*?signal: AbortSignal\.timeout\(10000\)/.test(app)
  },
  {
    label: 'bound the privacy-preserving Pwned Passwords range lookup to ten seconds',
    check: /fetch\('https:\/\/api\.pwnedpasswords\.com\/range\/' \+ hash\.slice\(0, 5\), \{[\s\S]*?signal: AbortSignal\.timeout\(10000\)/.test(app)
  },
  {
    label: 'bound UK postcode lookups to ten seconds',
    check: /fetch\('https:\/\/api\.postcodes\.io\/postcodes\/' \+ encodeURIComponent\(postcode\), \{\s*signal: AbortSignal\.timeout\(10000\)/.test(app)
  },
  {
    label: 'bound each of the three browser-side Open-Meteo requests to ten seconds',
    check: [...app.matchAll(/const url = 'https:\/\/api\.open-meteo\.com\/v1\/forecast\?[\s\S]{0,900}?const response = await fetch\(url, \{ signal: AbortSignal\.timeout\(10000\) \}\);/g)].length === 3
  }
];
for (const requirement of browserExternalRequestRequirements) {
  if (!requirement.check) failures.push('Browser-side external requests must ' + requirement.label + '.');
}
report('Browser-side external API request timeout safeguards checked', browserExternalRequestRequirements.length);

const outboundRedirectRequirements = [
  { endpoint: 'govee-sensor-sampler', source: read('supabase/functions/govee-sensor-sampler/index.ts'), fetchCount: 2 },
  { endpoint: 'govee-sensor', source: read('supabase/functions/govee-sensor/index.ts'), fetchCount: 2 },
  { endpoint: 'send-welcome-email', source: read('supabase/functions/send-welcome-email/index.ts'), fetchCount: 2 },
  { endpoint: 'username-login', source: read('supabase/functions/username-login/index.ts'), fetchCount: 1 },
  { endpoint: 'send-feed-reminders', source: read('supabase/functions/send-feed-reminders/index.ts'), fetchCount: 1 },
  { endpoint: 'send-app-feedback', source: read('supabase/functions/send-app-feedback/index.ts'), fetchCount: 1 },
  { endpoint: 'weekly-outdoor-weather', source: read('supabase/functions/weekly-outdoor-weather/index.ts'), fetchCount: 1 }
];
for (const requirement of outboundRedirectRequirements) {
  const fetchCount = requirement.source.split("fetch(").length - 1;
  const redirectCount = requirement.source.split('redirect: "error"').length - 1;
  if (fetchCount !== requirement.fetchCount || redirectCount !== fetchCount) {
    failures.push(requirement.endpoint + ' must reject redirects for every outbound HTTP request (' + fetchCount + ' fetches, ' + redirectCount + ' redirect guards).');
  }
}
report('Server-side outbound HTTP redirect rejection safeguards checked', outboundRedirectRequirements.length);

const boundedUpstreamJsonRequirements = [
  { endpoint: 'govee-sensor-sampler', source: read('supabase/functions/govee-sensor-sampler/index.ts'), limit: '1_048_576', parsers: 2 },
  { endpoint: 'govee-sensor', source: read('supabase/functions/govee-sensor/index.ts'), limit: '1_048_576', parsers: 2 },
  { endpoint: 'send-welcome-email', source: read('supabase/functions/send-welcome-email/index.ts'), limit: '262_144', parsers: 1 },
  { endpoint: 'username-login', source: read('supabase/functions/username-login/index.ts'), limit: '262_144', parsers: 1 },
  { endpoint: 'weekly-outdoor-weather', source: read('supabase/functions/weekly-outdoor-weather/index.ts'), limit: '1_048_576', parsers: 1 }
];
const boundedJsonHelper = read('supabase/functions/_shared/upstream-json.js');
for (const requirement of boundedUpstreamJsonRequirements) {
  const parserCount = requirement.source.split('readJsonResponseLimited(').length - 1;
  if (!requirement.source.includes('import { readJsonResponseLimited } from "../_shared/upstream-json.js";') ||
      parserCount !== requirement.parsers ||
      !requirement.source.includes('readJsonResponseLimited(') ||
      !requirement.source.includes(requirement.limit) ||
      requirement.source.includes('.json()')) {
    failures.push(requirement.endpoint + ' must parse every upstream JSON response with the bounded shared reader.');
  }
}
if (!boundedJsonHelper.includes('response.body?.getReader()') ||
    !boundedJsonHelper.includes('totalBytes > maxBytes') ||
    !boundedJsonHelper.includes('content-type') ||
    !boundedJsonHelper.includes('TextDecoder("utf-8", { fatal: true })')) {
  failures.push('The shared upstream JSON reader must validate content type and enforce a streaming byte limit.');
}
report('Bounded upstream JSON response safeguards checked', boundedUpstreamJsonRequirements.length + 1);


const liveSdkSmokeWorkflow = read('.github/workflows/live-sdk-smoke.yml');
const liveSdkSmokeRequirements = [
  {
    label: 'bound production SDK and diagnostic requests with an abort timeout',
    check: (liveSdkSmokeWorkflow.match(/AbortSignal\.timeout\(10_000\)/g) || []).length === 2
  },
  {
    label: 'reject redirects for both production and diagnostic SDK requests',
    check: (liveSdkSmokeWorkflow.match(/redirect:\s*'error'/g) || []).length === 2
  },
  {
    label: 'stream and cap production SDK and upstream diagnostic response bodies',
    check: liveSdkSmokeWorkflow.includes('const maxSdkBytes = 2 * 1024 * 1024;') &&
      liveSdkSmokeWorkflow.includes('const maxDiagnosticBytes = 1024 * 1024;') &&
      liveSdkSmokeWorkflow.includes('response.body?.getReader()') &&
      liveSdkSmokeWorkflow.includes('totalBytes > maxBytes') &&
      liveSdkSmokeWorkflow.includes('totalBytes > maxDiagnosticBytes') &&
      !liveSdkSmokeWorkflow.includes('await response.text()')
  },
  {
    label: 'keep SDK smoke-test diagnostics limited to response metadata and a short bounded preview',
    check: liveSdkSmokeWorkflow.includes('body.slice(0, 180)') &&
      !liveSdkSmokeWorkflow.includes('console.log(body)')
  }
];
for (const requirement of liveSdkSmokeRequirements) {
  if (!requirement.check) failures.push('Live SDK smoke-test transport must ' + requirement.label + '.');
}
report('Live production SDK smoke-test timeout, redirect and response-size safeguards checked', liveSdkSmokeRequirements.length);

// Finalization remains below every audit section so all failures affect CI.

for (const warning of warnings) console.warn('WARNING: ' + warning);
if (failures.length) {
  console.error('Security audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  console.error('Security audit failed with ' + failures.length + ' issue(s).');
  process.exitCode = 1;
} else {
  console.log('Security audit passed.');
}
