<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { navigateToPage } from "@utils/navigation-utils";
import { onMount } from "svelte";
import Icon from "@/components/common/Icon.svelte";
import { FLOATING_PANEL_CLOSE_EVENT } from "@/utils/floating-panel-utils";
import { findPosts, prepareSearch } from "@/utils/pagefind";
import { createSearchController, emptySearch } from "@/utils/search-controller";
import { getSearchUrl } from "@/utils/url-utils";

let keyword = "";
let state = emptySearch;
const previewCount = 5;
const search = createSearchController(
	(term) => findPosts(term, previewCount),
	(next) => {
		state = next;
	},
);

const panel = () => document.getElementById("search-panel");

function togglePanel() {
	const closed = panel()?.classList.toggle("float-panel-closed");
	if (closed) return;
	// 面板组件会在 class 变化后取消 inert，随后把焦点移入移动端输入框。
	queueMicrotask(() => panel()?.querySelector("input")?.focus());
	prepareSearch();
	search.submit(keyword, 0);
}

function handleDesktopFocus(event: FocusEvent) {
	const input = event.currentTarget;
	if (
		input instanceof HTMLElement &&
		input.hasAttribute("data-floating-panel-focus-return")
	)
		return;
	prepareSearch();
	if (keyword.trim()) {
		panel()?.classList.remove("float-panel-closed");
		search.submit(keyword, 0);
	}
}

function handleInput(event: Event) {
	const input = event.currentTarget as HTMLInputElement;
	if (input.id === "search-input-desktop") {
		panel()?.classList.toggle("float-panel-closed", !input.value.trim());
	}
	search.submit(input.value);
}

function handleKeydown(event: KeyboardEvent) {
	if (event.key !== "Enter" || event.isComposing || !keyword.trim()) return;
	handleResultClick(event, getSearchUrl(keyword));
}

function handleResultClick(event: Event, url: string) {
	if (
		event instanceof MouseEvent &&
		(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
	)
		return;
	event.preventDefault();
	panel()?.classList.add("float-panel-closed");
	keyword = "";
	search.submit("");
	navigateToPage(url);
}

onMount(() => {
	const element = panel();
	const forget = () => search.submit("");
	const refresh = () => {
		if (document.hidden) {
			forget();
		} else if (
			keyword.trim() &&
			!element?.classList.contains("float-panel-closed")
		) {
			search.submit(keyword, 0);
		}
	};
	element?.addEventListener(FLOATING_PANEL_CLOSE_EVENT, forget);
	document.addEventListener("visibilitychange", refresh);
	window.addEventListener("pagehide", forget);
	window.addEventListener("pageshow", refresh);
	const timer = setInterval(() => {
		if (state.status === "ready") refresh();
	}, 60_000);
	return () => {
		clearInterval(timer);
		element?.removeEventListener(FLOATING_PANEL_CLOSE_EVENT, forget);
		document.removeEventListener("visibilitychange", refresh);
		window.removeEventListener("pagehide", forget);
		window.removeEventListener("pageshow", refresh);
		search.cancel();
	};
});
</script>

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex transition-all items-center h-11 mr-2 rounded-lg
      bg-black/4 hover:bg-black/6 focus-within:bg-black/6
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <Icon icon="material-symbols:search"
          class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
    <input id="search-input-desktop"
           placeholder={i18n(I18nKey.search)}
           aria-label={i18n(I18nKey.search)}
           bind:value={keyword}
           on:input={handleInput}
           on:keydown={handleKeydown}
           aria-controls="search-panel" data-floating-panel-no-expanded
           on:focus={handleDesktopFocus}
           class="transition-all pl-10 text-sm bg-transparent outline-0
         h-full w-40 active:w-60 focus:w-60 text-75"
    >
</div>

<!-- toggle btn for phone/tablet view -->
<button on:click={togglePanel} aria-label={i18n(I18nKey.search)} aria-controls="search-panel" aria-expanded="false" id="search-switch"
		class="btn-plain scale-animation lg:hidden! rounded-lg w-11 h-11 active:scale-90">
    <Icon icon="material-symbols:search" class="text-[1.25rem]"></Icon>
</button>

<!-- search panel -->
<div id="search-panel" class="float-panel float-panel-closed search-panel absolute md:w-120
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2"
     data-floating-panel data-floating-panel-trigger="search-switch search-input-desktop" inert aria-hidden="true">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/4 hover:bg-black/6 focus-within:bg-black/6
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <Icon icon="material-symbols:search"
              class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30"></Icon>
        <input placeholder={i18n(I18nKey.search)}
               aria-label={i18n(I18nKey.search)}
               bind:value={keyword}
               on:input={handleInput}
               on:keydown={handleKeydown}
               enterkeyhint="search"
               on:focus={prepareSearch}
               class="pl-10 absolute inset-0 text-sm bg-transparent outline-0
               focus:w-60 text-75"
        >
    </div>

    <!-- search results -->
    {#if state.status === "loading"}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchLoading)}
        </div>
    {:else if state.status === "error"}
        <button type="button" class="w-full rounded-xl px-3 py-3 text-(--btn-content)" on:click={() => search.submit(keyword, 0)}>
            {i18n(I18nKey.searchRetry)}
        </button>
    {:else if state.results.length > 0}
        {#each state.results as item}
            <a href={item.url}
               on:click={(e) => handleResultClick(e, item.url)}
               class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
           rounded-xl text-lg px-3 py-2 hover:bg-(--btn-plain-bg-hover) active:bg-(--btn-plain-bg-active)">
                <div class="transition text-90 inline-flex font-bold group-hover:text-(--primary)">
                    {@html item.meta.title}
                    <Icon icon="fa7-solid:chevron-right"
                          class="transition text-[0.75rem] translate-x-1 my-auto text-(--primary)"></Icon>
                </div>
                {#if item.excerpt.includes('<mark>')}
                    <div class="transition text-sm text-50" style="display: flex; align-items: flex-start; margin-top: 0.1rem">
                        <div>
                            {@html item.excerpt}
                        </div>
                    </div>
                {/if}

                {#if item.content && item.content.includes('<mark>')}
                    <div class="transition text-sm text-30" style="display: flex; align-items: flex-start; margin-top: 0.1rem">
                        <span style="display: inline-block; background-color: var(--btn-plain-bg-active); color: var(--primary); padding: 0.1em 0.4em; border-radius: 5px; font-size: 0.75em; font-weight: 600; margin-right: 0.5em; shrink: 0;">
                            {i18n(I18nKey.searchContent)}
                        </span>
                        <div>
                            {@html item.content}
                        </div>
                    </div>
                {/if}
            </a>
        {/each}
        {#if state.total > previewCount}
            <a href={getSearchUrl(keyword)}
               on:click={(e) => handleResultClick(e, getSearchUrl(keyword))}
               class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block rounded-xl text-lg px-3 py-2 hover:bg-(--btn-plain-bg-hover) active:bg-(--btn-plain-bg-active) text-(--primary) font-bold text-center">
                <span class="inline-flex items-center">
                    {i18n(I18nKey.searchViewMore).replace('{count}', (state.total - previewCount).toString())}
                    <Icon icon="fa7-solid:arrow-right" class="transition text-[0.75rem] ml-1"></Icon>
                </span>
            </a>
        {/if}
    {:else if keyword.trim()}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchNoResults)}
        </div>
    {:else}
        <div class="transition first-of-type:mt-2 lg:first-of-type:mt-0 block rounded-xl text-lg px-3 py-2 text-50">
            {i18n(I18nKey.searchTypeSomething)}
        </div>
    {/if}
    <a class="block px-3 py-3 text-sm text-(--btn-content) hover:underline" href={getSearchUrl(keyword)}
       on:click={(e) => handleResultClick(e, getSearchUrl(keyword))}>按段落搜索与提问 ↗</a>
</div>

<style>
    input:focus {
        outline: 0;
    }

    .search-panel {
        max-height: calc(100vh - 100px);
        overflow-y: auto;
    }
</style>
