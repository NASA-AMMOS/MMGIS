import F_ from '../Formulae_/Formulae_'
import L_ from '../Layers_/Layers_'
import Hammer from 'hammerjs'
import WebVR from '../../../external/THREE/WebVR'

import * as THREE from '../../../external/THREE/three118'

export default function (domEl, lookupPath, options) {
    options = options || {}

    var camera,
        controls,
        scene,
        renderer,
        sphere,
        sphereRadius = 100,
        sphereRot = 0,
        loader
    var raycaster = new THREE.Raycaster()
    var mouse = new THREE.Vector2()
    var layers = {}
    var wasInitialized = false
    var isOrbitControls = true
    var orbitControls, orientationControls
    var hammer
    var lastPinchScale
    var model
    var rafId = null
    var isRunning = false

    var webglSupport = (function () {
        try {
            var canvas = document.createElement('canvas')
            return !!(
                window.WebGLRenderingContext &&
                (canvas.getContext('webgl') ||
                    canvas.getContext('experimental-webgl'))
            )
        } catch (e) {
            return false
        }
    })()

    init()

    function init() {
        camera = new THREE.PerspectiveCamera(
            options.view || 75,
            domEl.offsetWidth / domEl.offsetHeight,
            0.0001,
            100
        )
        camera.position.x = 0
        camera.position.y = 10
        camera.position.z = 0

        if (webglSupport) {
            renderer = new THREE.WebGLRenderer()
            renderer.setPixelRatio(window.devicePixelRatio)
            renderer.setSize(domEl.offsetWidth, domEl.offsetHeight)
            renderer.setClearColor(0x000000)

            renderer.vr.enabled = true
            domEl.appendChild(WebVR.createButton(renderer))

            domEl.appendChild(renderer.domElement)

            orbitControls = new THREE.OrbitControls(camera, renderer.domElement)
            orbitControls.enablePan = true
            orbitControls.enableZoom = true
            orbitControls.autoRotate = false
            orbitControls.enableDamping = true
            orbitControls.dampingFactor = 0.13
            orbitControls.autoRotateSpeed = options.speed || 0.5
            orbitControls.flipPanUp = true
            orbitControls.panSpeed = 0.2
            orbitControls.rotateSpeed = 0.2

            orientationControls = new THREE.DeviceOrientationControls(camera)

            controls = orbitControls
            controls.target = new THREE.Vector3(0, 0, 0)

            controls.addEventListener('change', render)

            scene = new THREE.Scene()

            var grid = new THREE.GridHelper(100, 50, 0x181818, 0x080808)
            scene.add(grid)

            //Light
            var light = new THREE.AmbientLight(0xfefefe)
            scene.add(light)

            startLoop()

            wasInitialized = true
        }
    }

    function render() {
        if (!renderer || !scene || !camera) return
        renderer.render(scene, camera)
    }

    function animate() {
        if (!isRunning) return
        rafId = requestAnimationFrame(animate)
        controls.update()
        render()
    }

    function startLoop() {
        if (isRunning || !renderer) return
        isRunning = true
        animate()
    }

    function pause() {
        isRunning = false
        if (rafId != null) {
            cancelAnimationFrame(rafId)
            rafId = null
        }
    }

    function resume() {
        startLoop()
    }

    function resetView() {
        if (!camera || !controls) return
        camera.position.set(0, 10, 0)
        if (controls.target) controls.target.set(0, 0, 0)
        controls.update()
        render()
    }

    function resize() {
        if (
            renderer != undefined &&
            domEl &&
            domEl.offsetWidth > 0 &&
            domEl.offsetHeight > 0
        ) {
            camera.aspect = domEl.offsetWidth / domEl.offsetHeight
            camera.updateProjectionMatrix()
            renderer.setSize(domEl.offsetWidth, domEl.offsetHeight)
            render()
        }
    }

    function setTarget(posX, posY, posZ, tarX, tarY, tarZ) {
        if (posX != undefined && posY != undefined && posZ != undefined) {
            camera.position.set(posX, posY, posZ)
        }
        if (tarX != undefined && tarY != undefined && tarZ != undefined) {
            controls.target.x = tarX
            controls.target.y = tarY
            controls.target.z = tarZ
        }
        controls.update()
        render()
        startLoop()
    }

    function disposeObject(obj) {
        if (!obj) return
        obj.traverse(function (child) {
            if (child.geometry && typeof child.geometry.dispose === 'function') {
                child.geometry.dispose()
            }
            if (child.material) {
                const mats = Array.isArray(child.material)
                    ? child.material
                    : [child.material]
                mats.forEach(function (m) {
                    if (m && m.map && typeof m.map.dispose === 'function') {
                        m.map.dispose()
                    }
                    if (m && typeof m.dispose === 'function') {
                        m.dispose()
                    }
                })
            }
        })
    }

    function changeModel(modelFile, textureFile, callback, progressCallback) {
        // Remove and dispose old model
        if (model) {
            scene.remove(model)
            disposeObject(model)
            model = null
        }
        //Texture
        var ext = F_.getExtension(modelFile).toLowerCase()
        switch (ext) {
            case 'obj':
                var textureFile = textureFile //findTexture(modelFile, allFiles)

                var manager = new THREE.LoadingManager()
                manager.onProgress = function (item, loaded, total) {
                    return
                }
                var textureLoader = new THREE.TextureLoader(manager)
                var texture = textureLoader.load(textureFile)
                //Model
                var onProgress = function (xhr) {
                    if (xhr.lengthComputable) {
                        var percentComplete = (xhr.loaded / xhr.total) * 100
                        progressCallback(Math.round(percentComplete, 2))
                    }
                }
                var onError = function (xhr) {
                    console.error(
                        `Viewer - Failed to load .obj at: ${modelFile}`,
                        xhr
                    )
                    if (typeof progressCallback === 'function') {
                        progressCallback(100)
                    }
                }
                var loader = new THREE.OBJLoader(manager)
                loader.load(
                    modelFile,
                    function (object) {
                        model = object
                        model.traverse(function (child) {
                            if (child instanceof THREE.Mesh) {
                                child.material.map = texture
                            }
                        })
                        model.rotation.x = -Math.PI / 2
                        scene.add(model)
                        render()
                        startLoop()
                    },
                    onProgress,
                    onError
                )
                break
            case 'dae':
                var daeLoader = new THREE.ColladaLoader()
                daeLoader.load(
                    modelFile,
                    function (mesh) {
                        model = mesh.scene
                        //Done
                        scene.add(model)
                        //ugly as it waits for image to load
                        setTimeout(function () {
                            progressCallback(100)
                            render()
                            startLoop()
                        }, 2000)
                    },
                    onProgress,
                    function (error) {
                        //Error
                        console.log(
                            `Viewer - Failed to load .dae at: ${modelFile}`
                        )
                    }
                )
                break
            case 'gltf':
            case 'glb':
                let gltfLoader = new THREE.GLTFLoader()
                gltfLoader.load(
                    modelFile,
                    function (mesh) {
                        model = mesh.scene
                        //Done
                        scene.add(model)
                        //ugly as it waits for image to load
                        setTimeout(function () {
                            progressCallback(100)
                            render()
                            startLoop()
                        }, 2000)
                    },
                    onProgress,
                    function (error) {
                        //Error
                        console.error(
                            `Viewer - Failed to load ${ext} at: ${modelFile}`
                        )
                    }
                )
                break
            default:
                console.warn(`Viewer - Unsupported model type: ${ext}`)
        }
        if (ext && typeof callback === 'function') {
            callback()
        }
    }

    function findTexture(file, allFiles) {
        for (var i = 0; i < allFiles.length; i++) {
            if (file != allFiles[i].url) {
                //don't find its self
                if (
                    file.replace(/\.[^/.]+$/, '') ==
                    allFiles[i].url.replace(/\.[^/.]+$/, '')
                ) {
                    return allFiles[i].url
                }
            }
        }
        return null
    }

    return {
        changeModel: changeModel,
        camera: camera,
        controls: controls,
        setTarget: setTarget,
        resize: resize,
        pause: pause,
        resume: resume,
        resetView: resetView,
    }
}
