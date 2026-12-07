import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron';

export interface ContextMenuWebContentsTarget {
  replaceMisspelling: WebContents['replaceMisspelling'];
  session: {
    addWordToSpellCheckerDictionary: (word: string) => boolean;
  };
}

export function buildContextMenuTemplate(
  params: Pick<
    ContextMenuParams,
    'isEditable' | 'misspelledWord' | 'dictionarySuggestions' | 'editFlags' | 'selectionText'
  >,
  webContents: ContextMenuWebContentsTarget,
): MenuItemConstructorOptions[] {
  const template: MenuItemConstructorOptions[] = [];

  if (params.isEditable && params.misspelledWord) {
    const suggestions = params.dictionarySuggestions.slice(0, 6);
    if (suggestions.length > 0) {
      for (const suggestion of suggestions) {
        template.push({
          label: suggestion,
          click: () => {
            webContents.replaceMisspelling(suggestion);
          },
        });
      }
    } else {
      template.push({
        label: 'No spelling suggestions',
        enabled: false,
      });
    }

    template.push(
      { type: 'separator' },
      {
        label: 'Add to Dictionary',
        click: () => {
          webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord);
        },
      },
      { type: 'separator' },
    );
  }

  if (params.isEditable) {
    template.push(
      { role: 'undo', enabled: params.editFlags.canUndo },
      { role: 'redo', enabled: params.editFlags.canRedo },
      { type: 'separator' },
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { role: 'pasteAndMatchStyle', enabled: params.editFlags.canPaste },
      { role: 'selectAll', enabled: params.editFlags.canSelectAll },
    );
  } else if (params.selectionText.trim().length > 0) {
    template.push({ role: 'copy' }, { role: 'selectAll' });
  }

  return template;
}
