// Loaded only by the main SMS window
(function() {
  'use strict';

  var EPSILON = 2;
  var anchor = null;
  var box;

  function inThread(row) {
    return row && row.matches('li.message') && box && box.contains(row) && window.Navigation
           && Navigation.isCurrentPanel('thread') && !ValueDefault.isAttachmentPage && !ThreadUI.isLinkMode
           && !ConversationEdit.isInEditMode() && !NavigationMap.disableNav && !NavigationMap.optionMenuVisible
           && !OptionManager.isOptionMenuShown() && !DialogManager.isDialogShown();
  }

  function handles(row, key) {
    return (key === 'ArrowUp' || key === 'ArrowDown') && inThread(row);
  }

  function reading() {
    return box && !ConversationEdit.isInEditMode()
           && box.querySelector('li.message.focus, li.message.hasfocused, li.message.current-focus');
  }

  function awayFromEnd() {
    return box && !ConversationEdit.isInEditMode() && (box.scrollHeight - box.clientHeight - box.scrollTop > EPSILON
                                                       || reading());
  }

  function viewport() {
    var rect = box.getBoundingClientRect();
    var top = Math.max(0, rect.top + box.clientTop);
    var bottom = Math.min(window.innerHeight, rect.top + box.clientTop + box.clientHeight);
    ['messages-header', 'messages-compose-form', 'softkeyPanel'].forEach(function(id) {
      var element = document.getElementById(id);
      if (!element) {
        return;
      }
      var bounds = element.getBoundingClientRect();
      if (!bounds.height || bounds.bottom <= top || bounds.top >= bottom || getComputedStyle(element).visibility
          === 'hidden') {
        return;
      }
      if (id === 'messages-header') {
        top = bounds.bottom;
      } else {
        bottom = bounds.top;
      }
    });
    return {top: top, bottom: bottom, height: bottom - top};
  }

  function lineHeight(body) {
    var style = getComputedStyle(body);
    return parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
  }

  function remember(row) {
    anchor = null;
    if (!row || !box.contains(row)) {
      return;
    }
    var body = row.querySelector('.message-content-body') || row;
    var bounds = body.getBoundingClientRect();
    var view = viewport();
    if (!bounds.height || view.height <= 0) {
      return;
    }
    anchor = {
      row: row, thread: ThreadUI.currentThreadId, body: body, scroll: box.scrollTop, offset: bounds.top - view.top
    };
    if (bounds.top >= view.top || bounds.bottom <= view.top) {
      return;
    }
    var x = bounds.left + bounds.width / 2;
    var y = view.top + lineHeight(body) / 2;
    var range;
    if (document.caretPositionFromPoint) {
      var caret = document.caretPositionFromPoint(x, y);
      if (!caret) {
        return;
      }
      range = document.createRange();
      range.setStart(caret.offsetNode, caret.offset);
      range.collapse(true);
    } else if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    }
    if (range && body.contains(range.startContainer) && range.startContainer.nodeType === Node.TEXT_NODE) {
      var line = range.getBoundingClientRect();
      if (line.height) {
        anchor.range = range;
        anchor.line = line.top - view.top;
      }
    }
  }

  function restore() {
    if (!anchor) {
      return;
    }
    if (anchor.thread !== ThreadUI.currentThreadId || !box.contains(anchor.row)) {
      anchor = null;
      return;
    }
    if (document.hidden || !anchor.row.classList.contains('focus') || !Navigation.isCurrentPanel('thread')) {
      return;
    }
    var view = viewport();
    var bounds = anchor.body.getBoundingClientRect();
    if (!bounds.height || view.height <= 0) {
      return;
    }
    var delta = bounds.top - view.top - anchor.offset;
    if (anchor.range && anchor.body.contains(anchor.range.startContainer)) {
      var line = anchor.range.getBoundingClientRect();
      if (line.height) {
        delta = line.top - view.top - anchor.line;
      }
    }
    if (Math.abs(delta) >= 1) {
      box.scrollTop += delta;
      anchor.scroll = box.scrollTop;
    }
  }

  function step(row, key) {
    var view = viewport();
    var rect = row.getBoundingClientRect();
    var down = key === 'ArrowDown';
    var remaining = down ? rect.bottom - view.bottom : view.top - rect.top;
    if (remaining <= EPSILON || view.height <= 0) {
      return false;
    }
    var line = lineHeight(row.querySelector('.message-content-body') || row);
    var distance = Math.min(remaining, Math.max(1, view.height - 2 * line));
    var before = box.scrollTop;
    box.scrollTop += down ? distance : -distance;
    remember(row);
    return box.scrollTop !== before;
  }

  function enter(row, key) {
    anchor = null;
    if (row.classList.contains('hidden')) {
      var height = box.scrollHeight;
      var scroll = box.scrollTop;
      ThreadUI.showChunkOfMessages(ValueDefault.CHUNK_SIZE, key);
      if (key === 'ArrowUp') {
        box.scrollTop = scroll + box.scrollHeight - height;
      }
    }

    row.classList.add('focus');
    var view = viewport();
    var rect = row.getBoundingClientRect();
    var top = rect.top;
    var header = row.parentNode.previousElementSibling;
    if (!row.previousElementSibling && header && header.matches('.messages-date-group-header:not(.hidden)')) {
      var heading = header.getBoundingClientRect();
      if (heading.height && rect.bottom - heading.top <= view.height && getComputedStyle(header).visibility
          !== 'hidden') {
        top = heading.top;
      }
    }
    if (rect.height > view.height + EPSILON) {
      box.scrollTop += key === 'ArrowUp' ? rect.bottom - view.bottom : top - view.top;
    } else if (top < view.top - EPSILON) {
      box.scrollTop += top - view.top;
    } else if (rect.bottom > view.bottom + EPSILON) {
      box.scrollTop += rect.bottom - view.bottom;
    }
    remember(row);
  }

  window.addEventListener('DOMContentLoaded', function() {
    box = document.getElementById('messages-container');
    box.addEventListener('load', restore, true);
    box.addEventListener('focusin', function(event) {
      if ((!anchor || anchor.row !== event.target) && inThread(event.target)) {
        remember(event.target);
      }
    });
    box.addEventListener('scroll', function() {
      if (anchor && anchor.row === document.activeElement && anchor.scroll === box.scrollTop) {
        return;
      }
      if (inThread(document.activeElement)) {
        remember(document.activeElement);
      }
    });
    window.addEventListener('resize', restore);
    if (document.fonts) {
      document.fonts.addEventListener('loadingdone', restore);
    }
  });

  window.FlipfullReader = {
    handles: handles, step: step, enter: enter, reading: reading, awayFromEnd: awayFromEnd, restore: restore
  };
}());
