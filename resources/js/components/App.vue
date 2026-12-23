<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useBooks } from '../composables/useBooks';
import { useChapters, countWords } from '../composables/useChapters';
import { useCharacters } from '../composables/useCharacters';
import { useNotes } from '../composables/useNotes';
import { useSettings } from '../composables/useSettings';
import { useEditor } from '../composables/useEditor';
import { useChapterAnnotations } from '../composables/useChapterAnnotations';
import { saveNavigationState, loadNavigationState } from '../composables/usePersistedState';
import LibrarySidebar from './LibrarySidebar.vue';
import SettingsSidebar from './SettingsSidebar.vue';
import WritingPage from '../pages/WritingPage.vue';
import CharactersPage from '../pages/CharactersPage.vue';
import NotesPage from '../pages/NotesPage.vue';

// Mode management
const mode = ref('writing');

// Initialize composables
const {
    books,
    selectedBookId,
    selectedBook,
    openBooks,
    bookTitleDraft,
    loadBooks,
    createBook,
    updateBookTitle,
    deleteBook,
    toggleBook,
} = useBooks();

const {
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
} = useChapters(selectedBookId);

const {
    characters,
    selectedCharacterId,
    selectedCharacter,
    charactersByBook,
    characterDraft,
    bookCharactersOpen,
    loadCharacters,
    startNewCharacter,
    selectCharacter,
    saveCharacter,
    deleteCharacter,
    toggleBookCharacters,
} = useCharacters();

const {
    notes,
    selectedNoteId,
    selectedNote,
    notesByBook,
    noteDraft,
    bookNotesOpen,
    loadNotes,
    startNewNote,
    selectNote,
    saveNote,
    deleteNote,
    toggleBookNotes,
} = useNotes();

const {
    siteFontSize,
    editorFontSize,
    theme,
    loadSettings,
} = useSettings();

const {
    editorEl,
    editorInstance,
    isSaving,
    isDirty,
    isHeadingFaded,
    latestContent,
    currentSelection,
    saveTimers,
    ensureEditor,
    syncEditor,
    onTextChange,
    onSelectionChange,
    getEditorContent,
    applyAnnotation,
    removeAnnotationById,
    scrollToAnnotation,
    scheduleSave,
} = useEditor();

const {
    annotations,
    loadAnnotations,
    createAnnotation,
    deleteAnnotation,
    pruneOrphaned,
} = useChapterAnnotations();

// Computed properties
const activeBook = computed(() => {
    return selectedChapter.value?.book || selectedBook.value || null;
});

const noteBook = computed(() => {
    return books.value.find((book) => book.id === noteDraft.value.book_id) || null;
});

const bookStats = computed(() => {
    if (!selectedBook.value) {
        return {
            title: 'All books',
            chapters: filteredChapters.value.length,
        };
    }
    return {
        title: selectedBook.value.title,
        chapters: filteredChapters.value.length,
    };
});

// Load all data
const loadData = async () => {
    await Promise.all([
        loadBooks(),
        loadChapters(),
        loadCharacters(),
        loadNotes(),
    ]);
};

// Editor operations
const saveEditorContent = async () => {
    if (!selectedChapter.value || !editorInstance.value) {
        return;
    }
    const chapterId = selectedChapter.value.id;
    latestContent.value = getEditorContent();
    await updateChapterField(
        chapterId,
        {
            content: latestContent.value.text,
            content_delta: JSON.stringify(latestContent.value.delta),
            content_format: 'delta',
        },
        { applyLocal: true }
    );
    isDirty.value = false;
    await pruneOrphaned(latestContent.value.delta);
};

const queueContentSave = () => {
    scheduleSave('content', async () => {
        await saveEditorContent();
    }, 900);
};

let liveWordCountTimer = null;
const queueLiveWordCount = () => {
    clearTimeout(liveWordCountTimer);
    const chapterId = selectedChapterId.value;
    liveWordCountTimer = setTimeout(() => {
        if (editorInstance.value && selectedChapterId.value === chapterId) {
            liveWordCount.value = countWords(editorInstance.value.getText());
        }
    }, 250);
};

const handleEnsureEditor = async () => {
    const hadEditor = !!editorInstance.value;
    await ensureEditor();
    if (!hadEditor && editorInstance.value) {
        onTextChange(() => {
            queueContentSave();
            queueLiveWordCount();
        });
        onSelectionChange();
    }
};

const handleSyncEditor = () => {
    syncEditor(selectedChapter.value);
};

// Character handlers
const handleStartNewCharacter = () => {
    mode.value = 'characters';
    startNewCharacter();
};

const handleSelectCharacter = (character) => {
    mode.value = 'characters';
    selectCharacter(character);
};

const handleSaveCharacter = async () => {
    await saveCharacter();
    mode.value = 'characters';
};

const handleDeleteCharacter = async () => {
    await deleteCharacter();
    mode.value = 'writing';
};

// Note handlers
const handleStartNewNote = () => {
    mode.value = 'notes';
    startNewNote(activeBook.value?.id || books.value[0]?.id);
};

const handleSelectNote = (note) => {
    mode.value = 'notes';
    selectNote(note);
};

const handleSaveNote = async () => {
    try {
        await saveNote();
        mode.value = 'notes';
    } catch (err) {
        console.error('Failed to save note:', err);
    }
};

const handleDeleteNote = async (note = null) => {
    await deleteNote(note);
    if (!note || selectedNoteId.value === note?.id) {
        mode.value = 'writing';
    }
};

// Book/Chapter handlers
const handleUpdateBookTitle = () => {
    scheduleSave('book-title', async () => {
        const book = activeBook.value;
        if (!book) return;
        const value = bookTitleDraft.value.trim();
        if (!value || value === book.title) return;
        await updateBookTitle(book.id, value);
    });
};

const handleSaveChapterTitle = () => {
    scheduleSave('title', async () => {
        if (!selectedChapter.value) return;
        const value = titleDraft.value.trim();
        if (!value || value === selectedChapter.value.title) return;
        await updateChapterField(selectedChapter.value.id, { title: value });
    });
};

const handleSaveChapterPosition = () => {
    scheduleSave('position', async () => {
        if (!selectedChapter.value) return;
        const value = Number(positionDraft.value);
        if (!Number.isFinite(value) || value < 1) return;
        const position = value - 1;
        if (position === selectedChapter.value.position) return;
        await updateChapterField(selectedChapter.value.id, { position });
    });
};

const handleCreateChapter = async (book) => {
    const chapter = await createChapter(book);
    selectedBookId.value = book.id;
    if (chapter) {
        selectedChapterId.value = chapter.id;
        mode.value = 'writing';
    }
};

const handleDeleteBook = async (book) => {
    await deleteBook(book);
};

const handleDeleteChapter = async (chapter) => {
    await deleteChapter(chapter);
};

// Annotation handlers
const handleAddAnnotation = async ({ index, length, body }) => {
    if (!selectedChapter.value) return;
    const annotation = await createAnnotation(selectedChapter.value.id, index, length, body);
    applyAnnotation(index, length, annotation.id);
    await saveEditorContent();
};

const handleDeleteAnnotation = async (annotationId) => {
    removeAnnotationById(annotationId);
    await deleteAnnotation(annotationId);
    await saveEditorContent();
};

// Restore navigation state from localStorage
const restoreNavigationState = () => {
    const savedState = loadNavigationState();
    if (!savedState) {
        // No saved state - don't select anything by default
        selectedChapterId.value = null;
        selectedCharacterId.value = null;
        selectedNoteId.value = null;
        return;
    }

    // Restore the saved state
    if (savedState.mode) {
        mode.value = savedState.mode;
    }
    if (savedState.selectedBookId) {
        selectedBookId.value = savedState.selectedBookId;
    }
    if (savedState.selectedChapterId) {
        selectedChapterId.value = savedState.selectedChapterId;
    }
    if (savedState.selectedCharacterId) {
        selectedCharacterId.value = savedState.selectedCharacterId;
    }
    if (savedState.selectedNoteId) {
        selectedNoteId.value = savedState.selectedNoteId;
    }
};

// Save navigation state whenever it changes
const persistNavigationState = () => {
    saveNavigationState({
        mode: mode.value,
        selectedBookId: selectedBookId.value,
        selectedChapterId: selectedChapterId.value,
        selectedCharacterId: selectedCharacterId.value,
        selectedNoteId: selectedNoteId.value,
    });
};

// Initialize
onMounted(async () => {
    await loadData();
    restoreNavigationState();
    await handleEnsureEditor();
    handleSyncEditor();
    loadSettings();
    await loadAnnotations(selectedChapterId.value);
});

// Save state before page unload
onUnmounted(() => {
    persistNavigationState();
});

// Persist expanded book states
watch(openBooks, () => {
    localStorage.setItem('muse-open-books', JSON.stringify(openBooks.value));
}, { deep: true });

watch(bookCharactersOpen, () => {
    localStorage.setItem('muse-book-characters-open', JSON.stringify(bookCharactersOpen.value));
}, { deep: true });

watch(bookNotesOpen, () => {
    localStorage.setItem('muse-book-notes-open', JSON.stringify(bookNotesOpen.value));
}, { deep: true });

// Watchers
watch([mode, selectedBookId, selectedChapterId, selectedCharacterId, selectedNoteId], () => {
    persistNavigationState();
});

watch(selectedChapterId, async () => {
    await handleEnsureEditor();
    handleSyncEditor();
    titleDraft.value = selectedChapter.value?.title || '';
    bookTitleDraft.value = activeBook.value?.title || '';
    positionDraft.value =
        selectedChapter.value && selectedChapter.value.position !== null
            ? String(selectedChapter.value.position + 1)
            : '';
    await loadAnnotations(selectedChapterId.value);
});

watch(selectedBookId, () => {
    bookTitleDraft.value = activeBook.value?.title || '';
});

watch(selectedCharacterId, () => {
    if (!selectedCharacter.value) return;
    characterDraft.value = {
        name: selectedCharacter.value.name || '',
        notes: selectedCharacter.value.notes || '',
        book_ids: (selectedCharacter.value.books || []).map((book) => book.id),
    };
});

watch(selectedNoteId, () => {
    if (!selectedNote.value) return;
    noteDraft.value = {
        title: selectedNote.value.title || '',
        body: selectedNote.value.body || '',
        book_id: selectedNote.value.book_id,
    };
});
</script>

<template>
    <div class="min-h-screen bg-paper text-ink" :style="{ '--editor-font-size': `${editorFontSize}px` }">
        <div class="page-grid"></div>

        <header class="relative z-10 mx-auto flex w-full max-w-none items-center justify-between px-1 py-2">
            <div>
                <p class="text-xs uppercase tracking-[0.3em] text-ink/50">Muse Studio</p>
                <h1 class="text-3xl font-semibold">Writing Admin</h1>
            </div>
        </header>

        <main
            class="app-shell relative z-10 mx-auto grid w-full max-w-none gap-2 px-1 pb-6 lg:grid-cols-[360px_minmax(0,1fr)_240px]"
        >
            <LibrarySidebar
                :books="books"
                :selected-book-id="selectedBookId"
                :open-books="openBooks"
                :chapters-by-book="chaptersByBook"
                :chapter-word-counts="chapterWordCounts"
                :book-word-counts="bookWordCounts"
                :characters-by-book="charactersByBook"
                :notes-by-book="notesByBook"
                :book-characters-open="bookCharactersOpen"
                :book-notes-open="bookNotesOpen"
                :selected-chapter-id="selectedChapterId"
                :selected-character-id="selectedCharacterId"
                :selected-note-id="selectedNoteId"
                :mode="mode"
                @update:selected-book-id="selectedBookId = $event"
                @update:selected-chapter-id="selectedChapterId = $event"
                @update:selected-character-id="selectedCharacterId = $event"
                @update:selected-note-id="selectedNoteId = $event"
                @update:mode="mode = $event"
                @create-book="createBook"
                @create-chapter="handleCreateChapter"
                @delete-book="handleDeleteBook"
                @delete-chapter="handleDeleteChapter"
                @toggle-book="toggleBook"
                @toggle-book-characters="toggleBookCharacters"
                @toggle-book-notes="toggleBookNotes"
                @select-character="handleSelectCharacter"
                @start-new-character="handleStartNewCharacter"
                @select-note="handleSelectNote"
                @start-new-note="handleStartNewNote"
                @delete-note="handleDeleteNote"
            />

            <WritingPage
                v-show="mode === 'writing'"
                :selected-chapter="selectedChapter"
                :word-count="selectedChapter ? chapterWordCounts[selectedChapter.id] : 0"
                :is-saving="isSaving"
                :is-dirty="isDirty"
                :is-heading-faded="isHeadingFaded"
                :editor-font-size="editorFontSize"
                :current-selection="currentSelection"
                :annotations="annotations"
                @set-editor-el="editorEl = $event"
                @save-content="scheduleSave('manual', saveEditorContent, 0)"
                @ensure-editor="handleEnsureEditor"
                @sync-editor="handleSyncEditor"
                @add-annotation="handleAddAnnotation"
                @delete-annotation="handleDeleteAnnotation"
                @scroll-to-annotation="scrollToAnnotation"
            />

            <CharactersPage
                v-if="mode === 'characters'"
                :character-draft="characterDraft"
                :books="books"
                :selected-character-id="selectedCharacterId"
                @update:character-draft="characterDraft = $event"
                @save-character="handleSaveCharacter"
                @delete-character="handleDeleteCharacter"
                @update:mode="mode = $event"
            />

            <NotesPage
                v-if="mode === 'notes'"
                :note-draft="noteDraft"
                :books="books"
                :selected-note-id="selectedNoteId"
                @update:note-draft="noteDraft = $event"
                @save-note="handleSaveNote"
                @delete-note="handleDeleteNote"
                @update:mode="mode = $event"
            />

            <SettingsSidebar
                :mode="mode"
                :theme="theme"
                :site-font-size="siteFontSize"
                :editor-font-size="editorFontSize"
                :selected-chapter="selectedChapter"
                :selected-character="selectedCharacter"
                :active-book="activeBook"
                :note-book="noteBook"
                :book-stats="bookStats"
                :is-saving="isSaving"
                :note-draft="noteDraft"
                :character-draft="characterDraft"
                :book-title-draft="bookTitleDraft"
                :title-draft="titleDraft"
                :position-draft="positionDraft"
                @update:theme="theme = $event"
                @update:site-font-size="siteFontSize = $event"
                @update:editor-font-size="editorFontSize = $event"
                @update:book-title-draft="bookTitleDraft = $event"
                @update:title-draft="titleDraft = $event"
                @update:position-draft="positionDraft = $event"
                @update:mode="mode = $event"
                @save-book-title="handleUpdateBookTitle"
                @save-chapter-title="handleSaveChapterTitle"
                @save-chapter-position="handleSaveChapterPosition"
            />
        </main>
    </div>
</template>
