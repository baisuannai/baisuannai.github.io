/**
 * Unit tests for search/js/cb-search.js
 *
 * cb-search.js wires up the blog's search overlay. It has no module exports and
 * runs entirely off jQuery + the bootstrap3-typeahead plugin inside a
 * `$(document).ready(...)` handler, so these tests load the real source into a
 * jsdom document with a controlled jQuery, stubbed typeahead plugin, and stubbed
 * `$.getJSON`, then drive it through DOM events.
 */
const path = require("path");

const SCRIPT_PATH = path.join(__dirname, "..", "search", "js", "cb-search.js");

const SEARCH_HTML = `
  <button id="cb-search-btn">search</button>
  <div class="cb-search-tool" style="display:none">
    <button id="cb-close-btn">close</button>
    <input id="cb-search-content" type="text" />
  </div>
`;

/**
 * Build a fresh jQuery bound to the current jsdom window, install stubs for the
 * pieces cb-search.js depends on (the typeahead plugin and $.getJSON), and load
 * the source so its `$(document).ready(...)` body runs synchronously.
 */
function loadSearchScript({ json } = {}) {
  document.body.innerHTML = SEARCH_HTML;

  // In the jsdom environment jQuery auto-binds to the global window on require.
  // resetModules gives a fresh instance per load (and re-runs the cb-search
  // source below) so handlers/stubs don't leak across tests.
  jest.resetModules();
  const $ = require("jquery");

  // Stub the bootstrap3-typeahead plugin (not loaded in tests). Record the
  // options object so tests can inspect/exercise the afterSelect callback.
  const typeahead = jest.fn(function (options) {
    this.each(function () {
      this._typeaheadOptions = options;
    });
    return this;
  });
  $.fn.typeahead = typeahead;

  // Stub $.getJSON so no real network request happens. Returns a jqXHR-like
  // object exposing .done(). When json is provided, the callback fires
  // synchronously with it.
  const getJSON = jest.fn(function () {
    return {
      done(callback) {
        if (json !== undefined) {
          callback(json);
        }
        return this;
      },
    };
  });
  $.getJSON = getJSON;

  // Run the `$(document).ready(...)` body synchronously and deterministically
  // instead of relying on jQuery's async ready scheduling under jsdom.
  $.fn.ready = function (fn) {
    fn.call(document, $);
    return this;
  };

  // cb-search.js references `$`/`jQuery` as free globals.
  global.$ = $;
  global.jQuery = $;
  window.$ = $;
  window.jQuery = $;

  // Silence cb-search.js's decorative console.log banner.
  const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});

  // require (not eval) so Jest/istanbul instruments the file for coverage.
  require(SCRIPT_PATH);

  return { $, typeahead, getJSON, logSpy };
}

function ctrlKeyup($, $target) {
  $target.trigger($.Event("keyup", { keyCode: 17 }));
}

function escKeyup($, $target) {
  $target.trigger($.Event("keyup", { keyCode: 27 }));
}

describe("cb-search.js", () => {
  let originalDateNow;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalDateNow) {
      Date.now = originalDateNow;
      originalDateNow = undefined;
    }
  });

  test("registers handlers and requests the search index on ready", async () => {
    const { getJSON } = await loadSearchScript();
    expect(getJSON).toHaveBeenCalledTimes(1);
    expect(getJSON).toHaveBeenCalledWith("/search/cb-search.json");
  });

  test("double Ctrl press within 500ms opens the search overlay", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");
    expect(tool.style.display).toBe("none");

    // Two Ctrl keyups close together (gap < 500ms) toggle the overlay open.
    let t = 1000;
    jest.spyOn(Date.prototype, "getTime").mockImplementation(() => t);
    ctrlKeyup($, $(document));
    t = 1200; // 200ms gap
    ctrlKeyup($, $(document));

    expect(tool.style.display).toBe("block");
    expect(document.activeElement.id).toBe("cb-search-content");
  });

  test("double Ctrl press toggles the overlay closed again", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");

    let t = 1000;
    jest.spyOn(Date.prototype, "getTime").mockImplementation(() => t);
    ctrlKeyup($, $(document));
    t = 1200;
    ctrlKeyup($, $(document)); // opened
    expect(tool.style.display).toBe("block");

    t = 5000; // reset gap so timer base is fresh
    ctrlKeyup($, $(document));
    t = 5200;
    ctrlKeyup($, $(document)); // closed
    expect(tool.style.display).toBe("none");
  });

  // cb-search.js binds a second keyup handler directly on `#cb-search-content`
  // that duplicates the document-level Ctrl toggle logic. Since keyup bubbles
  // from the input to document, both handlers normally run and the document one
  // (which resets the shared timer) shadows the input one. Removing the document
  // handler lets us drive the input handler's own toggle branch directly.
  test("double Ctrl press on the search input toggles the overlay", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");
    const $input = $("#cb-search-content");

    $(document).off("keyup");

    let t = 1000;
    jest.spyOn(Date.prototype, "getTime").mockImplementation(() => t);

    ctrlKeyup($, $input);
    t = 1200; // 200ms gap < 500ms opens
    ctrlKeyup($, $input);
    expect(tool.style.display).toBe("block");

    t = 5000;
    ctrlKeyup($, $input);
    t = 5200; // 200ms gap < 500ms closes
    ctrlKeyup($, $input);
    expect(tool.style.display).toBe("none");
  });

  test("Ctrl presses more than 500ms apart do not open the overlay", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");

    let t = 1000;
    jest.spyOn(Date.prototype, "getTime").mockImplementation(() => t);
    ctrlKeyup($, $(document));
    t = 2000; // 1000ms gap, too slow
    ctrlKeyup($, $(document));

    expect(tool.style.display).toBe("none");
  });

  test("Escape key hides the overlay", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");

    // Open it first via double Ctrl.
    let t = 1000;
    jest.spyOn(Date.prototype, "getTime").mockImplementation(() => t);
    ctrlKeyup($, $(document));
    t = 1200;
    ctrlKeyup($, $(document));
    expect(tool.style.display).toBe("block");

    escKeyup($, $(document));
    expect(tool.style.display).toBe("none");
  });

  test("unrelated keys do not affect the overlay", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");
    expect(tool.style.display).toBe("none");

    // A regular letter key (not Ctrl/Esc) should be ignored by both handlers.
    $(document).trigger($.Event("keyup", { keyCode: 65 }));
    $("#cb-search-content").trigger($.Event("keyup", { keyCode: 65 }));

    expect(tool.style.display).toBe("none");
  });

  test("search button click shows overlay and focuses input", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");

    $("#cb-search-btn").trigger("click");

    expect(tool.style.display).toBe("block");
    expect(document.activeElement.id).toBe("cb-search-content");
  });

  test("close button click hides the overlay", async () => {
    const { $ } = await loadSearchScript();
    const tool = document.querySelector(".cb-search-tool");

    $("#cb-search-btn").trigger("click");
    expect(tool.style.display).toBe("block");

    $("#cb-close-btn").trigger("click");
    expect(tool.style.display).toBe("none");
  });

  test("populates typeahead source from a successful JSON response", async () => {
    const json = {
      code: 0,
      data: [
        { title: "First Post", url: "/2018/01/01/first.html" },
        { title: "Second Post", url: "/2018/02/02/second.html" },
      ],
    };
    const { typeahead } = await loadSearchScript({ json });

    expect(typeahead).toHaveBeenCalledTimes(1);
    const options = typeahead.mock.calls[0][0];
    expect(options.source).toEqual(["First Post", "Second Post"]);
    expect(typeof options.afterSelect).toBe("function");
  });

  test("does not initialise typeahead when response code is non-zero", async () => {
    const json = { code: 1, data: [{ title: "X", url: "/x" }] };
    const { typeahead } = await loadSearchScript({ json });
    expect(typeahead).not.toHaveBeenCalled();
  });

  test("afterSelect navigates to the URL matching the selected title", async () => {
    const json = {
      code: 0,
      data: [
        { title: "First Post", url: "/2018/01/01/first.html" },
        { title: "Second Post", url: "/2018/02/02/second.html" },
      ],
    };
    const { $, typeahead } = await loadSearchScript({ json });

    // Capture navigation instead of letting jsdom attempt it.
    delete window.location;
    window.location = { href: "" };

    const options = typeahead.mock.calls[0][0];
    const tool = document.querySelector(".cb-search-tool");
    $(".cb-search-tool").css("display", "block");

    const returned = options.afterSelect("Second Post");

    expect(window.location.href).toBe("/2018/02/02/second.html");
    expect(returned).toBe("Second Post");
    expect(tool.style.display).toBe("none");
  });
});
