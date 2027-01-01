import React, { useState, useEffect, useRef, useCallback } from 'react'
import useUIStore from '../../store/uiStore'
import BottomBar from '../../BottomBar'
import Toggle from '../../../../../design-system/components/Toggle/Toggle'
import Dropdown from '../../../../../design-system/components/Dropdown/Dropdown'
import IconButton from '../../../../../design-system/components/IconButton/IconButton'
import Tooltip from '../../../../../design-system/components/Tooltip/Tooltip'
import ConfirmationModal from '../ConfirmationModal/ConfirmationModal'
import Modal from '../Modal/Modal'

import Connections_ from '../../../Connections_/Connections_'
import AccountMenu from '../AccountMenu/AccountMenu'
import { avatarColor } from '../AccountMenu/avatarColor'
import styles from './TopBar.module.css'

const STATUS_CONFIG = {
    RELOAD: {
        icon: 'mdi-reload-alert',
        color: 'var(--color-h)',
        tooltip: 'Updates available — click to reload MMGIS',
    },
    ADD_LAYER: {
        icon: 'mdi-reload',
        color: 'var(--color-green)',
        tooltip: 'New layers available — click to update',
    },
    DISCONNECTED: {
        icon: 'mdi-alert-outline',
        color: 'var(--color-r1)',
        tooltip: 'WebSocket connection closed',
    },
}

function StatusIndicator() {
    const statusType = useUIStore((s) => s.statusIndicator)
    const config = statusType ? STATUS_CONFIG[statusType] : null

    const handleClick = useCallback(() => {
        if (!statusType) return
        if (statusType === 'RELOAD' || statusType === 'DISCONNECTED') {
            ConfirmationModal.prompt(
                'Do you want to reload MMGIS to receive new updates?',
                (isYes) => { if (isYes) location.reload() }
            )
        } else if (statusType === 'ADD_LAYER') {
            const L_ = require('../../../Layers_/Layers_').default
            const UserInterface_ = require('../../UserInterfaceBridge').default
            // Show the layer update modal via LayerUpdatedControl's modal logic
            let table = [
                '<table class="table" style="text-align: left;">',
                '<tr style="font-width: bold"><th style="column-width: 100px">Action</th><th>Layer name</th></tr>',
            ]
            const esc = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
            for (let i in L_.addLayerQueue) {
                const { newLayerName, type } = L_.addLayerQueue[i]
                const typePrettify = type.split(/(?=[A-Z])/).map((e) => e.charAt(0).toUpperCase() + e.slice(1).toLowerCase())
                table.push(`<tr><td style="column-width: 100px">${esc(typePrettify.join(' '))}</td><td>${esc(newLayerName)}</td></tr>`)
            }
            table.push('</table>')
            const modalContent = [
                "<div id='mainSettingsModal'>",
                    "<div id='mainSettingsModalTitle'>",
                        "<div><i class='mdi mdi-reload mdi-18px'></i><div>Update map layers</div></div>",
                        "<div id='mainSettingsModalClose'><i class='mmgisHoverBlue mdi mdi-close mdi-18px'></i></div>",
                    "</div>",
                    "<div id='update-modal-content'>",
                        "<div class='update-modal-section'>",
                            "<div class='update-modal-section-title'>The following changes can be updated:</div>",
                            "<div class='update-modal-table-container'>",
                            ...table,
                            "</div>",
                            "<div id='update-modal-actions'>",
                                "<div class='update-modal-flex'>",
                                    "<div class='drawToolFileCancel drawToolButton1'>Cancel</div>",
                                    "<div class='drawToolFileSave drawToolButton1'>Update</div>",
                                "</div>",
                            "</div>",
                        "</div>",
                    "</div>",
                "</div>",
            ].join('\n')

            Modal.set(modalContent, function () {
                const $ = require('jquery')
                $('.drawToolFileSave').on('click', function () {
                    Modal.remove()
                    L_.updateQueueLayers()
                    UserInterface_.removeLayerUpdateButton()
                })
                $('.drawToolFileCancel').on('click', function () { Modal.remove() })
                $('#mainSettingsModalClose').on('click', function () { Modal.remove() })
            }, function () {})
        }
    }, [statusType])

    return (
        <div
            className={styles.statusIndicator}
            style={{ display: config ? 'flex' : 'none', alignItems: 'center' }}
            onClick={handleClick}
        >
            {config && (
                <Tooltip content={config.tooltip} placement="bottom">
                    <i
                        className={`mdi ${config.icon} mdi-18px`}
                        style={{ color: config.color }}
                    />
                </Tooltip>
            )}
        </div>
    )
}

function TopBar({ userInterface }) {
    const topBarLeftRef = useRef(null)
    const isMobile = useUIStore((s) => s.isMobile)
    const lookConfig = useUIStore((s) => s.lookConfig)

    const hasStatus = useUIStore((s) => !!s.statusIndicator)
    const hasViewer = useUIStore((s) => s.hasViewer)
    const hasGlobe = useUIStore((s) => s.hasGlobe)
    const viewerMediaCount = useUIStore((s) => s.viewerFeatureMediaCount)
    const viewerGraphCount = useUIStore((s) => s.viewerFeatureGraphCount)
    const viewerBadgeSeq = useUIStore((s) => s.viewerFeatureBadgeSeq)
    const showPanelToggles = hasViewer || hasGlobe

    const [viewerOpen, setViewerOpen] = useState(false)
    const [mapOpen, setMapOpen] = useState(true)
    const [globeOpen, setGlobeOpen] = useState(false)
    const [pulseViewer, setPulseViewer] = useState(false)
    const [username, setUsername] = useState(null)
    const [accountProvider, setAccountProvider] = useState(null)
    const [menuAnchor, setMenuAnchor] = useState(null)
    const toggle = (e) => {
        const el = e.currentTarget
        setMenuAnchor((a) => (a ? null : el))
    }

    useEffect(() => {
        const el = topBarLeftRef.current
        if (el) {
            const handleWheel = (e) => {
                e.preventDefault()
                el.scrollLeft += e.deltaY
            }
            el.addEventListener('wheel', handleWheel, { passive: false })
            return () => el.removeEventListener('wheel', handleWheel)
        }
    }, [])

    // Sync panel open states from store
    useEffect(() => {
        const unsub = useUIStore.subscribe((state) => {
            setViewerOpen(state.pxIsViewer > 0)
            setMapOpen(state.pxIsMap > 0)
            setGlobeOpen(state.pxIsGlobe > 0)
        })
        // Initial sync
        const s = useUIStore.getState()
        setViewerOpen(s.pxIsViewer > 0)
        setMapOpen(s.pxIsMap > 0)
        setGlobeOpen(s.pxIsGlobe > 0)
        return unsub
    }, [])

    // The account button opens the account menu, which also lists services
    // when this mission's tools use any
    const [connUI, setConnUI] = useState(Connections_.uiState())
    useEffect(() => Connections_.onUI(setConnUI), [])

    // Sync user login state
    useEffect(() => {
        function syncUser() {
            if (window.mmgisglobal && window.mmgisglobal.user && window.mmgisglobal.user !== 'guest') {
                setUsername(window.mmgisglobal.user)
                setAccountProvider(window.mmgisglobal.accountProvider || null)
            } else {
                setUsername(null)
                setAccountProvider(null)
            }
        }
        syncUser()
        const interval = setInterval(syncUser, 2000)
        document.addEventListener('mmgis:accountprovider', syncUser)
        return () => {
            clearInterval(interval)
            document.removeEventListener('mmgis:accountprovider', syncUser)
        }
    }, [])

    // Hide the jQuery #loginDiv and #loginoutButton since we handle user UI in React now
    useEffect(() => {
        const loginDiv = document.getElementById('loginDiv')
        if (loginDiv) loginDiv.style.display = 'none'
        const loginoutBtn = document.getElementById('loginoutButton')
        if (loginoutBtn) loginoutBtn.style.display = 'none'
        return () => {
            if (loginDiv) loginDiv.style.display = ''
            if (loginoutBtn) loginoutBtn.style.display = ''
        }
    }, [])

    const handleToggleViewer = useCallback(() => {
        if (userInterface && userInterface.setPanelPercents) {
            if (isMobile) {
                const isOpen = useUIStore.getState().pxIsViewer > 0
                if (!isOpen) {
                    userInterface.setPanelPercents(100, 0, 0)
                }
                return
            }
            const pp = userInterface.getPanelPercents()
            const newState = !(useUIStore.getState().pxIsViewer > 0)
            if (newState) {
                const globeAmt = pp.globe > 0 ? 33 : 0
                const mapAmt = 100 - 33 - globeAmt
                userInterface.setPanelPercents(33, mapAmt, globeAmt)
            } else {
                if (pp.map > 0 && pp.globe > 0) {
                    userInterface.setPanelPercents(0, pp.map + pp.viewer / 2, pp.globe + pp.viewer / 2)
                } else if (pp.map > 0) {
                    userInterface.setPanelPercents(0, pp.map + pp.viewer, 0)
                } else if (pp.globe > 0) {
                    userInterface.setPanelPercents(0, 0, pp.globe + pp.viewer)
                } else {
                    userInterface.setPanelPercents(0, 100, 0)
                }
            }
        }
    }, [userInterface, isMobile])

    const handleToggleMap = useCallback(() => {
        if (userInterface && userInterface.setPanelPercents) {
            if (isMobile) {
                const isOpen = useUIStore.getState().pxIsMap > 0
                if (!isOpen) {
                    userInterface.setPanelPercents(0, 100, 0)
                }
                return
            }
            const pp = userInterface.getPanelPercents()
            const newState = !(useUIStore.getState().pxIsMap > 0)
            if (newState) {
                if (pp.viewer > 0 && pp.globe > 0) {
                    userInterface.setPanelPercents(pp.viewer / 2, 50, pp.globe / 2)
                } else if (pp.viewer > 0) {
                    userInterface.setPanelPercents(pp.viewer / 2, 50, 0)
                } else if (pp.globe > 0) {
                    userInterface.setPanelPercents(0, 50, pp.globe / 2)
                } else {
                    userInterface.setPanelPercents(0, 100, 0)
                }
            } else {
                if (pp.viewer > 0 || pp.globe > 0) {
                    if (pp.viewer > 0 && pp.globe > 0) {
                        userInterface.setPanelPercents(pp.viewer + pp.map / 2, 0, pp.globe + pp.map / 2)
                    } else if (pp.viewer > 0) {
                        userInterface.setPanelPercents(pp.viewer + pp.map, 0, 0)
                    } else {
                        userInterface.setPanelPercents(0, 0, pp.globe + pp.map)
                    }
                }
            }
        }
    }, [userInterface, isMobile])

    const handleToggleGlobe = useCallback(() => {
        if (userInterface && userInterface.setPanelPercents) {
            const Globe_ = require('../../../Globe_/Globe_').default
            const newState = !(useUIStore.getState().pxIsGlobe > 0)

            if (isMobile) {
                const isOpen = useUIStore.getState().pxIsGlobe > 0
                if (!isOpen) {
                    userInterface.setPanelPercents(0, 0, 100)
                    if (!Globe_.hasBeenOpened) {
                        requestAnimationFrame(() => {
                            if (!Globe_.hasBeenOpened) {
                                Globe_.init()
                                Globe_.hasBeenOpened = true
                            }
                            requestAnimationFrame(() => {
                                if (Globe_.litho) Globe_.litho.invalidateSize()
                            })
                        })
                    }
                }
                return
            }

            const pp = userInterface.getPanelPercents()
            if (newState) {
                const viewerAmt = pp.viewer > 0 ? 33 : 0
                const mapAmt = 100 - 33 - viewerAmt
                userInterface.setPanelPercents(viewerAmt, mapAmt, 33)
                if (!Globe_.hasBeenOpened) {
                    requestAnimationFrame(() => {
                        if (!Globe_.hasBeenOpened) {
                            Globe_.init()
                            Globe_.hasBeenOpened = true
                        }
                        requestAnimationFrame(() => {
                            if (Globe_.litho) Globe_.litho.invalidateSize()
                        })
                    })
                }
            } else {
                if (pp.map > 0 && pp.viewer > 0) {
                    userInterface.setPanelPercents(pp.viewer + pp.globe / 2, pp.map + pp.globe / 2, 0)
                } else if (pp.map > 0) {
                    userInterface.setPanelPercents(0, pp.map + pp.globe, 0)
                } else if (pp.viewer > 0) {
                    userInterface.setPanelPercents(pp.viewer + pp.globe, 0, 0)
                } else {
                    userInterface.setPanelPercents(0, 100, 0)
                }
            }
        }
    }, [userInterface, isMobile])

    // Gently pulse the Viewer toggle when Viewer is closed and a newly clicked
    // feature has associated media or layer graphs.
    useEffect(() => {
        if (
            viewerBadgeSeq > 0 &&
            !viewerOpen &&
            (viewerMediaCount > 0 || viewerGraphCount > 0)
        ) {
            setPulseViewer(true)
            const t = setTimeout(() => setPulseViewer(false), 1800)
            return () => clearTimeout(t)
        }
        setPulseViewer(false)
    }, [viewerBadgeSeq, viewerOpen, viewerMediaCount, viewerGraphCount])

    const viewerTooltip = (() => {
        const parts = []
        if (viewerMediaCount > 0) {
            parts.push(
                `${viewerMediaCount} ${viewerMediaCount === 1 ? 'media item' : 'media items'}`
            )
        }
        if (viewerGraphCount > 0) {
            parts.push(
                `${viewerGraphCount} ${viewerGraphCount === 1 ? 'graph' : 'graphs'}`
            )
        }
        if (parts.length === 0) return 'Toggle Viewer panel'
        return `${viewerOpen ? 'Viewer' : 'Open Viewer'} — ${parts.join(', ')} for selected feature`
    })()

    // TopBar stays full-width always — tool panel floats underneath it
    const topBarStyle = {}
    if (isMobile) {
        topBarStyle.background = 'var(--color-a)'
        topBarStyle.paddingLeft = '34px'
    } else {
        topBarStyle.paddingLeft = '40px'
    }

    return (
        <div id="topBar" style={topBarStyle}>
            <div id="topBarLeft" className="hideScrollbar" ref={topBarLeftRef}>
                <div id="topBarMain" className={hasStatus ? 'hasStatus' : ''}>
                    <StatusIndicator />
                    <div id="topBarTitle">
                        <div id="topBarTitleName" tabIndex={200}>
                            {window.mmgisglobal.name}
                        </div>
                    </div>
                </div>
                <div id="topBarSecondary">
                    <div
                        className="mainDescription"
                        title="Go to active item"
                    ></div>
                    <div
                        className="mainInfo"
                        title="Go to featured item"
                    ></div>
                </div>
            </div>
            <div id="topBarRight">

            </div>

            {/* Panel toggles + user area + kebab menu */}
            <div className={styles.reactOverlay} style={isMobile ? { gap: '6px' } : undefined}>
                    {showPanelToggles && (
                        <Toggle.Group className={styles.panelToggles}>
                            {hasViewer && (
                                <Tooltip content={viewerTooltip} placement="bottom">
                                    <Toggle
                                        className={`${styles.panelToggleBtn} ${pulseViewer ? styles.viewerPulse : ''}`}
                                        pressed={viewerOpen}
                                        onPressedChange={handleToggleViewer}
                                    >
                                        <i className={`mdi mdi-image-multiple-outline ${styles.panelIcon}`} />
                                        <span>Viewer</span>
                                        {(viewerMediaCount > 0 || viewerGraphCount > 0) && (
                                            <span className={styles.microBadges}>
                                                {viewerMediaCount > 0 && (
                                                    <span
                                                        className={`${styles.microBadge} ${styles.microBadgeMedia}`}
                                                        aria-label={`${viewerMediaCount} media`}
                                                    >
                                                        <i className="mdi mdi-image-outline" />
                                                        {viewerMediaCount}
                                                    </span>
                                                )}
                                                {viewerGraphCount > 0 && (
                                                    <span
                                                        className={`${styles.microBadge} ${styles.microBadgeGraph}`}
                                                        aria-label={`${viewerGraphCount} graphs`}
                                                    >
                                                        <i className="mdi mdi-chart-line" />
                                                        {viewerGraphCount}
                                                    </span>
                                                )}
                                            </span>
                                        )}
                                    </Toggle>
                                </Tooltip>
                            )}
                            <Tooltip content="Toggle Map panel" placement="bottom">
                                <Toggle
                                    className={styles.panelToggleBtn}
                                    pressed={mapOpen}
                                    onPressedChange={handleToggleMap}
                                >
                                    <i className={`mdi mdi-map-outline ${styles.panelIcon}`} />
                                    <span>Map</span>
                                </Toggle>
                            </Tooltip>
                            {hasGlobe && (
                                <Tooltip content="Toggle Globe panel" placement="bottom">
                                    <Toggle
                                        className={styles.panelToggleBtn}
                                        pressed={globeOpen}
                                        onPressedChange={handleToggleGlobe}
                                    >
                                        <i className={`mdi mdi-earth ${styles.panelIcon}`} />
                                        <span>Globe</span>
                                    </Toggle>
                                </Tooltip>
                            )}
                        </Toggle.Group>
                    )}

                    {/* Services only, on public sites */}
                    {connUI.hasMenu && window.mmgisglobal && window.mmgisglobal.SITE_ACCESS === 'public' && (
                        <div className={styles.userArea}>
                            <IconButton
                                id="connectionsButton"
                                title="Services"
                                className={`${menuAnchor != null ? styles.menuOpen : ''} ${connUI.needsConnection ? styles.needsConnection : ''}`}
                                onClick={toggle}
                            >
                                <i className="mdi mdi-connection" style={{ fontSize: 16 }} />
                            </IconButton>
                        </div>
                    )}

                    {/* User account area — hidden when SITE_ACCESS=public */}
                    {typeof window !== 'undefined' && window.mmgisglobal && window.mmgisglobal.SITE_ACCESS !== 'public' && (
                        <div className={styles.userArea}>
                            {username ? (
                                <div
                                    id="accountButton"
                                    className={`${styles.userAvatar} ${menuAnchor != null ? styles.menuOpen : ''} ${connUI.needsConnection ? styles.needsConnection : ''}`}
                                    role="button"
                                    aria-label={`Account: ${username}${accountProvider ? `, signed in with ${accountProvider.title}` : ''}`}
                                    style={{ background: avatarColor(username) }}
                                    onClick={toggle}
                                >
                                    {username[0].toUpperCase()}
                                </div>
                            ) : (
                                <IconButton
                                    id="accountButton"
                                    title={connUI.hasMenu ? 'Sign in and services' : 'Sign in'}
                                    className={`${menuAnchor != null ? styles.menuOpen : ''} ${connUI.needsConnection ? styles.needsConnection : ''}`}
                                    onClick={toggle}
                                >
                                    <i className="mdi mdi-login" style={{ fontSize: 16 }} />
                                </IconButton>
                            )}
                        </div>
                    )}

                    {/* Right menu (kebab) */}
                    <Dropdown
                        trigger={
                            <IconButton className={styles.menuBtn}>
                                <i className="mdi mdi-dots-vertical" style={{ fontSize: 20 }} />
                            </IconButton>
                        }
                    >
                        {!isMobile && (
                            <Dropdown.Item onClick={() => BottomBar.toggleHotkeys(true)}>
                                <i className="mdi mdi-keyboard" style={{ marginRight: 8, fontSize: 14 }} />
                                Keyboard Shortcuts
                            </Dropdown.Item>
                        )}
                        {lookConfig.settings !== false && (
                            <Dropdown.Item onClick={() => BottomBar.toggleSettings(true)}>
                                <i className="mdi mdi-cog" style={{ marginRight: 8, fontSize: 14 }} />
                                Settings
                            </Dropdown.Item>
                        )}
                        <Dropdown.Item onClick={() => BottomBar.showAboutModal()}>
                            <i className="mdi mdi-information-outline" style={{ marginRight: 8, fontSize: 14 }} />
                            About
                        </Dropdown.Item>
                    </Dropdown>
                    {menuAnchor && (
                        <AccountMenu
                            anchor={menuAnchor}
                            onClose={() => setMenuAnchor(null)}
                        />
                    )}
                </div>
        </div>
    )
}

export default TopBar
