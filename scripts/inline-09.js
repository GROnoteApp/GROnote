
        function openFeedbackModal() {
            const modal = document.getElementById('feedback-modal');
            if (modal) {
                modal.classList.remove('hidden');
                document.body.classList.add('overflow-hidden');
                const field = document.getElementById('app-feedback-message');
                if (field) setTimeout(() => field.focus(), 100);
            }
        }

        function closeFeedbackModal() {
            const modal = document.getElementById('feedback-modal');
            if (modal) modal.classList.add('hidden');
            document.body.classList.remove('overflow-hidden');
        }

        function handleFeedbackScreenshotChange(input) {
            const file = input && input.files ? input.files[0] : null;
            const preview = document.getElementById('app-feedback-screenshot-preview');
            const name = document.getElementById('app-feedback-screenshot-name');
            if (!file) {
                if (preview) preview.classList.add('hidden');
                return;
            }
            const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
            if (!allowedTypes.includes(file.type)) {
                alert('Please attach a PNG, JPG or WebP image.');
                input.value = '';
                if (preview) preview.classList.add('hidden');
                return;
            }
            if (file.size > 5 * 1024 * 1024) {
                alert('The screenshot must be 5 MB or smaller.');
                input.value = '';
                if (preview) preview.classList.add('hidden');
                return;
            }
            if (name) name.textContent = file.name;
            if (preview) preview.classList.remove('hidden');
        }

        function removeFeedbackScreenshot() {
            const input = document.getElementById('app-feedback-screenshot');
            const preview = document.getElementById('app-feedback-screenshot-preview');
            if (input) input.value = '';
            if (preview) preview.classList.add('hidden');
        }

        async function readFeedbackResponseJson(response) {
            const maxResponseBytes = 64 * 1024;
            const contentType = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
            if (contentType !== 'application/json' && !contentType.endsWith('+json')) return {};
            const contentLength = response.headers.get('content-length');
            if (contentLength && (!/^\\d+$/.test(contentLength) || Number(contentLength) > maxResponseBytes)) {
                try { await response.body?.cancel(); } catch (_) {}
                return {};
            }
            const reader = response.body?.getReader();
            if (!reader) return {};
            const chunks = [];
            let totalBytes = 0;
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    totalBytes += value.byteLength;
                    if (totalBytes > maxResponseBytes) {
                        try { await reader.cancel(); } catch (_) {}
                        return {};
                    }
                    chunks.push(value);
                }
                const bytes = new Uint8Array(totalBytes);
                let offset = 0;
                for (const chunk of chunks) {
                    bytes.set(chunk, offset);
                    offset += chunk.byteLength;
                }
                return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            } catch (_) {
                try { await reader.cancel(); } catch (_) {}
                return {};
            }
        }

        async function sendAppFeedback(event) {
            if (event) event.preventDefault();
            const form = document.getElementById('app-feedback-form');
            const field = document.getElementById('app-feedback-message');
            const screenshotInput = document.getElementById('app-feedback-screenshot');
            const screenshotFile = screenshotInput && screenshotInput.files ? screenshotInput.files[0] : null;
            const button = form ? form.querySelector('button[type="submit"]') : null;
            const buttonLabel = button ? button.querySelector('span') : null;
            const message = field ? field.value.trim() : '';
            if (!message) {
                alert('Please enter your feedback before submitting.');
                if (field) field.focus();
                return;
            }
            if (button) button.disabled = true;
            if (buttonLabel) buttonLabel.textContent = 'Sending...';
            try {
                let screenshot = null;
                if (screenshotFile) {
                    if (screenshotFile.size > 5 * 1024 * 1024) throw new Error('The screenshot must be 5 MB or smaller.');
                    const dataUrl = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result);
                        reader.onerror = () => reject(new Error('The screenshot could not be read. Please try again.'));
                        reader.readAsDataURL(screenshotFile);
                    });
                    screenshot = {
                        filename: screenshotFile.name,
                        contentType: screenshotFile.type,
                        content: String(dataUrl).split(',')[1]
                    };
                }
                const { data: feedbackAuth } = await supabaseClient.auth.getSession();
                const feedbackToken = feedbackAuth?.session?.access_token;
                if (!feedbackToken) throw new Error('Please sign in again before sending feedback.');
                const response = await fetch('https://symklyxbcztdsmktvhgj.supabase.co/functions/v1/send-app-feedback', {
                    method: 'POST',
                    signal: AbortSignal.timeout(15000),
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + feedbackToken
                    },
                    body: JSON.stringify({ message, screenshot })
                });
                const result = await readFeedbackResponseJson(response);
                if (!response.ok || !result.ok) {
                    throw new Error(result.error || 'Your feedback could not be sent. Please try again.');
                }
                if (field) field.value = '';
                removeFeedbackScreenshot();
                closeFeedbackModal();
                alert('Thank you! Your feedback has been sent.');
            } catch (error) {
                alert(error.message || 'Unable to send feedback right now. Please try again.');
            } finally {
                if (button) button.disabled = false;
                if (buttonLabel) buttonLabel.textContent = 'Submit feedback';
            }
        }
    