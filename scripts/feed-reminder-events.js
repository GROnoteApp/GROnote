/* External click handling for the feed-reminder management modal. */
(() => {
    const actions = {
        'close': () => window.closeFeedReminderManager?.(),
        'record-completed': () => window.recordFeedReminderCompleted?.(),
        'toggle-edit': () => document.getElementById('feed-reminder-manage-edit')?.classList.toggle('hidden'),
        'save-schedule': () => window.saveEditedFeedSchedule?.(),
        'turn-off': () => window.turnOffFeedReminder?.()
    };

    document.addEventListener('click', event => {
        const control = event.target.closest('[data-gr-feed-action]');
        if (!control) return;

        if (control.dataset.grFeedAction === 'backdrop-close') {
            if (event.target === control) window.closeFeedReminderManager?.();
            return;
        }

        const action = actions[control.dataset.grFeedAction];
        if (action) action();
    });
})();
