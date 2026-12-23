import { ref, computed, watch } from 'vue';
import { useApi } from './useApi';

// Whitespace-separated tokens that contain at least one letter or digit,
// so stray punctuation like a spaced em dash isn't counted as a word.
export function countWords(text) {
    if (!text) {
        return 0;
    }
    return text
        .trim()
        .split(/\s+/)
        .filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function useChapters(selectedBookId) {
    const chapters = ref([]);
    const selectedChapterId = ref(null);
    const titleDraft = ref('');
    const positionDraft = ref('');

    const { apiRequest, getCsrfToken } = useApi();

    const filteredChapters = computed(() => {
        if (selectedBookId.value === 'all') {
            return chapters.value;
        }
        return chapters.value.filter((chapter) => chapter.book_id === selectedBookId.value);
    });

    const chaptersByBook = computed(() => {
        const groups = chapters.value.reduce((acc, chapter) => {
            acc[chapter.book_id] = acc[chapter.book_id] || [];
            acc[chapter.book_id].push(chapter);
            return acc;
        }, {});
        Object.values(groups).forEach((group) => {
            group.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
        });
        return groups;
    });

    const selectedChapter = computed(() => {
        return chapters.value.find((chapter) => chapter.id === selectedChapterId.value) || null;
    });

    // Live count for the chapter open in the editor; null means "use saved content".
    const liveWordCount = ref(null);
    watch(selectedChapterId, () => {
        liveWordCount.value = null;
    });

    const chapterWordCounts = computed(() => {
        const counts = {};
        for (const chapter of chapters.value) {
            counts[chapter.id] =
                chapter.id === selectedChapterId.value && liveWordCount.value !== null
                    ? liveWordCount.value
                    : countWords(chapter.content);
        }
        return counts;
    });

    const bookWordCounts = computed(() => {
        const totals = {};
        for (const chapter of chapters.value) {
            totals[chapter.book_id] = (totals[chapter.book_id] || 0) + chapterWordCounts.value[chapter.id];
        }
        return totals;
    });

    const loadChapters = async () => {
        chapters.value = await fetch('/api/chapters').then(res => res.json());
        // Don't auto-select first chapter - let App.vue handle restoration from localStorage
    };

    const createChapter = async (book) => {
        if (!book?.id) {
            return null;
        }
        const title = window.prompt(`New chapter title for "${book.title}"`);
        if (!title) {
            return null;
        }

        const chapter = await apiRequest('/api/chapters', {
            method: 'POST',
            body: JSON.stringify({ book_id: book.id, title }),
        });

        await loadChapters();
        return chapter;
    };

    const updateChapterField = async (chapterId, payload, { refresh = false, applyLocal = true } = {}) => {
        const updated = await apiRequest(`/api/chapters/${chapterId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
        });

        if (applyLocal && updated) {
            const index = chapters.value.findIndex((chapter) => chapter.id === chapterId);
            if (index !== -1) {
                Object.assign(chapters.value[index], updated);
            }
        }

        if (refresh) {
            await loadChapters();
        }
    };

    const deleteChapter = async (chapter) => {
        if (!chapter?.id) {
            return;
        }
        const confirmed = window.confirm(`Delete "${chapter.title}"?`);
        if (!confirmed) {
            return;
        }

        await fetch(`/api/chapters/${chapter.id}`, {
            method: 'DELETE',
            headers: {
                'X-CSRF-TOKEN': getCsrfToken(),
            },
            credentials: 'same-origin',
        });

        await loadChapters();

        if (selectedChapterId.value === chapter.id) {
            selectedChapterId.value = chapters.value[0]?.id ?? null;
        }
    };

    return {
        chapters,
        selectedChapterId,
        selectedChapter,
        filteredChapters,
        chaptersByBook,
        liveWordCount,
        chapterWordCounts,
        bookWordCounts,
        titleDraft,
        positionDraft,
        loadChapters,
        createChapter,
        updateChapterField,
        deleteChapter,
    };
}
