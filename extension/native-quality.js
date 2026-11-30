(() => {
  let active = false;
  document.addEventListener('hotstar-android:live-config', event => { active = event.detail === true; });

  function restoreMenu(args) {
    const optionMap = args[0]?.data?.option_list_map;
    const controls = args[2];
    const menu = controls?.data?.player_control_menu;
    const items = menu?.data?.items;

    if (!active || !optionMap || !controls?.data || (items !== undefined && !Array.isArray(items))) {
      return args;
    }

    const currentItems = items ? [...items] : [];
    const hasType = t => currentItems.some(item => item?.open_settings_item?.types?.includes(t));

    // Copy standard click actions from existing settings items (e.g. Speed) if present
    const templateActions = currentItems.find(i => i?.open_settings_item?.actions)?.open_settings_item?.actions;

    let modified = false;

    // 1. Restore Video Quality
    const videoList = optionMap.video?.video_quality_list;
    if (Array.isArray(videoList?.video_quality_option) && videoList.video_quality_option.length && !hasType('VIDEO_QUALITY')) {
      currentItems.push({
        open_settings_item: {
          title: typeof videoList.title === 'string' && videoList.title.trim() ? videoList.title : 'Quality',
          icon: 'icon-settings-fill',
          types: ['VIDEO_QUALITY'],
          ...(templateActions ? { actions: templateActions } : {})
        }
      });
      modified = true;
    }

    // 2. Restore Audio & Subtitles
    // Note: BFF only sends { title: "SUBTITLES", type: "SUBTITLE" } without an array because
    // Shaka Player populates the actual tracks dynamically from the HLS/DASH manifest.
    const audioList = optionMap.audio?.audio_language_list;
    const subtitleList = optionMap.subtitle?.subtitle_list;

    const audioSubTypes = [];
    if (audioList && !hasType('AUDIO_LANGUAGE')) audioSubTypes.push('AUDIO_LANGUAGE');
    if (subtitleList && !hasType('SUBTITLE')) audioSubTypes.push('SUBTITLE');

    if (audioSubTypes.length > 0) {
      currentItems.push({
        open_settings_item: {
          title: audioSubTypes.length === 2 ? 'Audio & Subtitles' : (subtitleList?.title || audioList?.title || 'Subtitles'),
          icon: 'icon-subtitle-fill',
          types: audioSubTypes,
          ...(templateActions ? { actions: templateActions } : {}),
          alt: { label: 'Audio and Subtitles' }
        }
      });
      modified = true;
    }

    if (!modified) return args;

    const next = args.slice();
    next[2] = {
      ...controls,
      data: {
        ...controls.data,
        player_control_menu: {
          ...menu,
          data: {
            ...menu?.data,
            items: currentItems
          }
        }
      }
    };
    return next;
  }

  const wrapped = new WeakSet();
  function patch(chunk) {
    const modules = Array.isArray(chunk) && chunk[1];
    if (!modules || typeof modules !== 'object') return;

    for (const id of Object.keys(modules)) {
      const factory = modules[id];
      if (typeof factory !== 'function' || wrapped.has(factory) ||
          !Function.prototype.toString.call(factory).includes('configSettingsTypeMap')) continue;

      const replacement = function (module, exports, require) {
        const loader = new Proxy(require, {
          get(target, key, receiver) {
            if (key !== 'd') return Reflect.get(target, key, receiver);
            return (object, definitions) => {
              if (typeof definitions.dataFormatter === 'function') {
                const read = definitions.dataFormatter;
                const format = function (...args) {
                  return Reflect.apply(read(), this, restoreMenu(args));
                };
                definitions = { ...definitions, dataFormatter: () => format };
              }
              return target.d(object, definitions);
            };
          }
        });
        return Reflect.apply(factory, this, [module, exports, loader]);
      };
      wrapped.add(replacement);
      modules[id] = replacement;
    }
  }

  const chunks = window.webpackChunk_N_E = window.webpackChunk_N_E || [];
  chunks.forEach(patch);
  const wrap = push => function (...entries) { entries.forEach(patch); return Reflect.apply(push, this, entries); };
  let push = wrap(chunks.push);
  Object.defineProperty(chunks, 'push', { configurable: true, get: () => push, set: next => { push = wrap(next); } });
})();