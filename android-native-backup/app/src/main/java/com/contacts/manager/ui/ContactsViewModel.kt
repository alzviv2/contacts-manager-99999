package com.contacts.manager.ui

import android.app.Application
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.contacts.manager.BuildConfig
import com.contacts.manager.data.SearchIndexedContact
import com.contacts.manager.data.SmartContactSearch
import com.contacts.manager.data.SmartSearchFilters
import com.contacts.manager.data.SmartSortOrder
import com.contacts.manager.data.YemenData
import com.contacts.manager.data.local.AppUpdateStateEntity
import com.contacts.manager.data.local.ChangeRequestEntity
import com.contacts.manager.data.local.ContactEntity
import com.contacts.manager.data.local.CustomFieldItem
import com.contacts.manager.data.local.DirectoryBundleDatabase
import com.contacts.manager.data.local.DistrictEntity
import com.contacts.manager.data.local.GeoLocationEntity
import com.contacts.manager.data.local.UserSessionEntity
import com.contacts.manager.data.local.UserStateDatabase
import com.contacts.manager.data.remote.FirebaseSyncRepository
import com.contacts.manager.sync.SilentSyncWorker
import com.contacts.manager.ui.theme.AppThemeId
import com.contacts.manager.update.ApkDownloadResult
import com.contacts.manager.update.AppUpdateConfig
import com.contacts.manager.update.AppUpdateManager
import com.contacts.manager.update.InstallLaunchResult
import com.contacts.manager.update.UpdateEvaluation
import com.google.firebase.firestore.ListenerRegistration
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

enum class SortOrder(val labelAr: String) {
    ASC("ترتيب أبجدي (أ ← ي)"),
    DESC("ترتيب أبجدي (ي ← أ)"),
    RECENT("الأحدث إضافة وتعديلاً")
}

data class DisplayPrefs(
    val theme: AppThemeId = AppThemeId.LIGHT,
    val highContrast: Boolean = false,
    val fontSize: String = "md", // sm | md | lg
    val cardDensity: String = "comfortable", // compact | comfortable | spacious
    val showResultsBar: Boolean = true,
    val showCountBadge: Boolean = true,
    val showCountInSearch: Boolean = true
)

data class DirectoryUiState(
    val authInitialized: Boolean = false,
    val session: UserSessionEntity? = null,
    val authError: String? = null,
    val authSuccess: String? = null,
    val isSigningIn: Boolean = false,
    val isSyncing: Boolean = false,
    val toastMessage: String? = null,
    val prefs: DisplayPrefs = DisplayPrefs(),
    val searchQuery: String = "",
    val filterBatch: String = "",
    val filterGovernorate: String = "",
    val filterDistrict: String = "",
    val filterSubDistrict: String = "",
    val sortOrder: SortOrder = SortOrder.ASC,
    val totalCount: Int = 0,
    val allBatches: List<String> = emptyList(),
    val availableFilterGovernorates: List<String> = emptyList(),
    val availableFilterDistricts: List<String> = emptyList(),
    val availableFilterSubDistricts: List<String> = emptyList(),
    val allContacts: List<ContactEntity> = emptyList(),
    val contacts: List<ContactEntity> = emptyList(),
    val districts: List<DistrictEntity> = emptyList(),
    val geoNodes: List<GeoLocationEntity> = emptyList(),
    val changeRequests: List<ChangeRequestEntity> = emptyList(),
    val pendingRequestsCount: Int = 0,
    val pendingMutationsCount: Int = 0,
    val appUpdateConfig: AppUpdateConfig? = null,
    val appUpdateEvaluation: UpdateEvaluation = UpdateEvaluation(false, false, false, false, ""),
    val apkDownloadProgress: Int? = null,
    val apkDownloadError: String? = null,
    val readyApkPath: String? = null,
    val isPublishingUpdate: Boolean = false
)

@OptIn(ExperimentalCoroutinesApi::class)
class ContactsViewModel(application: Application) : AndroidViewModel(application) {
    private val userDao = UserStateDatabase.getInstance(application).userStateDao()
    private val repo = FirebaseSyncRepository(application)
    private val sp = application.getSharedPreferences("contacts_prefs_v2", Context.MODE_PRIVATE)
    private var listeners: List<ListenerRegistration> = emptyList()
    private var appUpdateListener: ListenerRegistration? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    private val _authInitialized = MutableStateFlow(false)
    private val _session = MutableStateFlow<UserSessionEntity?>(null)
    private val _authError = MutableStateFlow<String?>(null)
    private val _authSuccess = MutableStateFlow<String?>(null)
    private val _isSigningIn = MutableStateFlow(false)
    private val _isSyncing = MutableStateFlow(false)
    private val _toast = MutableStateFlow<String?>(null)
    private val _prefs = MutableStateFlow(loadPrefs())
    private val _searchQuery = MutableStateFlow("")
    private val _filterBatch = MutableStateFlow("")
    private val _filterGov = MutableStateFlow("")
    private val _filterDist = MutableStateFlow("")
    private val _filterSubDist = MutableStateFlow("")
    private val _sortOrder = MutableStateFlow(SortOrder.ASC)

    private val _appUpdateConfig = MutableStateFlow<AppUpdateConfig?>(null)
    private val _apkDownloadProgress = MutableStateFlow<Int?>(null)
    private val _apkDownloadError = MutableStateFlow<String?>(null)
    private val _readyApkPath = MutableStateFlow<String?>(null)
    private val _isPublishingUpdate = MutableStateFlow(false)

    private fun loadPrefs(): DisplayPrefs = DisplayPrefs(
        theme = AppThemeId.fromId(sp.getString("theme", "light")),
        highContrast = sp.getBoolean("highContrast", false),
        fontSize = sp.getString("fontSize", "md") ?: "md",
        cardDensity = sp.getString("cardDensity", "comfortable") ?: "comfortable",
        showResultsBar = sp.getBoolean("showResultsBar", true),
        showCountBadge = sp.getBoolean("showCountBadge", true),
        showCountInSearch = sp.getBoolean("showCountInSearch", true)
    )

    private fun savePrefs(next: DisplayPrefs) {
        _prefs.value = next
        sp.edit()
            .putString("theme", next.theme.id)
            .putBoolean("highContrast", next.highContrast)
            .putString("fontSize", next.fontSize)
            .putString("cardDensity", next.cardDensity)
            .putBoolean("showResultsBar", next.showResultsBar)
            .putBoolean("showCountBadge", next.showCountBadge)
            .putBoolean("showCountInSearch", next.showCountInSearch)
            .apply()
    }

    private fun batchPriority(batch: String): Int = when (batch.trim()) {
        "41" -> 0
        "40" -> 1
        else -> 2
    }

    private val allContactsFlow = DirectoryBundleDatabase.reloadGeneration
        .flatMapLatest {
            DirectoryBundleDatabase.getInstance(application).directoryDao().observeAllContacts()
        }
        .distinctUntilChanged()

    private val districtsFlow = DirectoryBundleDatabase.reloadGeneration
        .flatMapLatest {
            DirectoryBundleDatabase.getInstance(application).directoryDao().observeDistricts()
        }

    private val geoLocationsFlow = DirectoryBundleDatabase.reloadGeneration
        .flatMapLatest {
            DirectoryBundleDatabase.getInstance(application).directoryDao().observeGeoLocations()
        }

    private val indexedContactsFlow = allContactsFlow
        .map { list -> list to SmartContactSearch.buildIndex(list) }
        .flowOn(Dispatchers.Default)

    private val updateMetaFlow = combine(
        _appUpdateConfig,
        userDao.observeAppUpdateState(),
        userDao.observePendingMutationCount(),
        _apkDownloadProgress,
        _apkDownloadError
    ) { cfg, updateState, pendingMutCount, progress, dlErr ->
        listOf(cfg, updateState, pendingMutCount, progress, dlErr)
    }

    private val updateActionMetaFlow = combine(_readyApkPath, _isPublishingUpdate) { path, publishing ->
        path to publishing
    }

    @Suppress("UNCHECKED_CAST")
    val uiState: StateFlow<DirectoryUiState> = combine(
        combine(_authInitialized, _session, _authError, _authSuccess, _isSigningIn) { init, sess, err, ok, loading ->
            listOf(init, sess, err, ok, loading)
        },
        combine(_isSyncing, _toast, _prefs, _searchQuery, _sortOrder) { values ->
            values.toList()
        },
        combine(_filterBatch, _filterGov, _filterDist, _filterSubDist) { b, g, d, sd ->
            listOf(b, g, d, sd)
        },
        indexedContactsFlow,
        districtsFlow,
        geoLocationsFlow,
        userDao.observeChangeRequests(),
        combine(updateMetaFlow, updateActionMetaFlow) { meta, actionMeta ->
            meta + listOf(actionMeta.first, actionMeta.second)
        }
    ) { values ->
        val authMeta = values[0] as List<Any?>
        val uiMeta = values[1] as List<Any?>
        val filterMeta = values[2] as List<Any?>
        val contactsPair = values[3] as Pair<List<ContactEntity>, List<SearchIndexedContact>>
        val allContacts = contactsPair.first
        val searchIndex = contactsPair.second
        val districts = values[4] as List<DistrictEntity>
        val geoNodes = values[5] as List<GeoLocationEntity>
        val changeRequests = values[6] as List<ChangeRequestEntity>
        val updMeta = values[7] as List<Any?>

        val authInitialized = authMeta[0] as Boolean
        val session = authMeta[1] as UserSessionEntity?
        val authError = authMeta[2] as String?
        val authSuccess = authMeta[3] as String?
        val isSigningIn = authMeta[4] as Boolean

        val isSyncing = uiMeta[0] as Boolean
        val toastMessage = uiMeta[1] as String?
        val prefs = uiMeta[2] as DisplayPrefs
        val query = uiMeta[3] as String
        val sortOrder = uiMeta[4] as SortOrder

        val batch = filterMeta[0] as String
        val gov = filterMeta[1] as String
        val dist = filterMeta[2] as String
        val subDist = filterMeta[3] as String

        val liveCfg = updMeta[0] as AppUpdateConfig?
        val updateState = updMeta[1] as AppUpdateStateEntity?
        val pendingMutCount = updMeta[2] as Int
        val apkProgress = updMeta[3] as Int?
        val apkError = updMeta[4] as String?
        val readyApkPath = updMeta[5] as String?
        val isPublishingUpdate = updMeta[6] as Boolean

        val effectiveCfg = liveCfg ?: updateState?.cachedConfigJson?.let { AppUpdateConfig.fromJsonString(it) }
        val evaluation = AppUpdateManager.evaluateUpdate(
            config = effectiveCfg,
            installedVersionCode = BuildConfig.VERSION_CODE,
            dismissedVersionCode = updateState?.dismissedVersionCode ?: 0
        )

        val allBatches = allContacts.map { it.batchNumber.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .sortedWith { a, b ->
                val pa = batchPriority(a)
                val pb = batchPriority(b)
                if (pa != pb) pa - pb else a.compareTo(b)
            }

        val availableFilterGovs = YemenData.getSelectableGovernorates(districts, allContacts, geoNodes)
        val availableFilterDists = if (gov.isNotEmpty()) {
            YemenData.getDistrictsForLocation("", gov, districts, allContacts, geoNodes).sorted()
        } else emptyList()
        val availableFilterSubDists = if (dist.isNotEmpty() && !YemenData.isAmanatCapital(gov)) {
            YemenData.getSubDistrictsForLocation("", gov, dist, geoNodes, allContacts).sorted()
        } else emptyList()

        val smartSortOrder = when (sortOrder) {
            SortOrder.ASC -> SmartSortOrder.ASC
            SortOrder.DESC -> SmartSortOrder.DESC
            SortOrder.RECENT -> SmartSortOrder.RECENT
        }

        val filtered = SmartContactSearch.searchIndexedContacts(
            index = searchIndex,
            rawQuery = query,
            filters = SmartSearchFilters(
                filterBatch = batch,
                filterGovernorate = gov,
                filterDistrict = dist,
                filterSubDistrict = subDist
            ),
            sortOrder = smartSortOrder
        )

        DirectoryUiState(
            authInitialized = authInitialized,
            session = session,
            authError = authError,
            authSuccess = authSuccess,
            isSigningIn = isSigningIn,
            isSyncing = isSyncing,
            toastMessage = toastMessage,
            prefs = prefs,
            searchQuery = query,
            filterBatch = batch,
            filterGovernorate = gov,
            filterDistrict = dist,
            filterSubDistrict = subDist,
            sortOrder = sortOrder,
            totalCount = allContacts.size,
            allBatches = allBatches,
            availableFilterGovernorates = availableFilterGovs,
            availableFilterDistricts = availableFilterDists,
            availableFilterSubDistricts = availableFilterSubDists,
            allContacts = allContacts,
            contacts = filtered,
            districts = districts,
            geoNodes = geoNodes,
            changeRequests = changeRequests,
            pendingRequestsCount = changeRequests.count { it.status == "pending" },
            pendingMutationsCount = pendingMutCount,
            appUpdateConfig = effectiveCfg,
            appUpdateEvaluation = evaluation,
            apkDownloadProgress = apkProgress,
            apkDownloadError = apkError,
            readyApkPath = readyApkPath,
            isPublishingUpdate = isPublishingUpdate
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), DirectoryUiState())

    init {
        refreshSessionAndListeners()
        startAppUpdateWatchers()
        registerConnectivityAutoSync()
    }

    private fun startAppUpdateWatchers() {
        viewModelScope.launch(Dispatchers.IO) {
            repo.fetchAppUpdateConfig()?.let { cfg ->
                _appUpdateConfig.value = cfg
            }
        }
        appUpdateListener?.remove()
        appUpdateListener = repo.listenToAppUpdateConfig(viewModelScope) { cfg ->
            _appUpdateConfig.value = cfg
        }
    }

    private fun registerConnectivityAutoSync() {
        runCatching {
            val cm = getApplication<Application>().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    SilentSyncWorker.enqueue(getApplication())
                    viewModelScope.launch(Dispatchers.IO) {
                        repo.fetchAppUpdateConfig()?.let { cfg ->
                            _appUpdateConfig.value = cfg
                        }
                        val sess = _session.value
                        if (sess != null && sess.active && !_isSyncing.value) {
                            _isSyncing.value = true
                            try {
                                repo.forceCloudRefresh(sess)
                            } finally {
                                _isSyncing.value = false
                            }
                        }
                    }
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                cm.registerDefaultNetworkCallback(cb)
            } else {
                val req = NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()
                cm.registerNetworkCallback(req, cb)
            }
            networkCallback = cb
        }
    }

    fun showToast(msg: String) {
        viewModelScope.launch {
            _toast.value = msg
            delay(2500)
            if (_toast.value == msg) _toast.value = null
        }
    }

    fun setSigningIn(loading: Boolean) { _isSigningIn.value = loading }
    fun setAuthError(msg: String?) { _authError.value = msg; _authSuccess.value = null; _isSigningIn.value = false }
    fun setAuthSuccess(msg: String?) { _authSuccess.value = msg; _authError.value = null; _isSigningIn.value = false }
    fun clearAuthFeedback() { _authError.value = null; _authSuccess.value = null }

    fun refreshSessionAndListeners(onResolved: ((UserSessionEntity?) -> Unit)? = null) {
        viewModelScope.launch(Dispatchers.IO) {
            val resolved = repo.resolveCurrentSession()
            val profileErr = repo.consumeLastSessionResolveError()
            _session.value = resolved
            _isSigningIn.value = false
            _authInitialized.value = true
            if (resolved != null && resolved.active) {
                _authError.value = null
                listeners.forEach { it.remove() }
                listeners = repo.startRealtimeListeners(resolved, viewModelScope)
                SilentSyncWorker.enqueue(getApplication())
            } else if (resolved == null && !profileErr.isNullOrBlank()) {
                _authError.value = profileErr
            }
            onResolved?.invoke(resolved)
        }
    }

    fun forceSyncNow() {
        val sess = _session.value ?: return
        if (!sess.active) return
        if (!repo.isOnline()) {
            showToast("أنت تعمل دون اتصال؛ ستتم المزامنة تلقائياً عند عودة الشبكة")
            return
        }
        viewModelScope.launch(Dispatchers.IO) {
            _isSyncing.value = true
            val ok = repo.forceCloudRefresh(sess)
            repo.fetchAppUpdateConfig()?.let { _appUpdateConfig.value = it }
            _isSyncing.value = false
            showToast(if (ok) "تمت المزامنة وتحديث البيانات بنجاح" else "تعذر تحديث البيانات حالياً")
        }
    }

    fun checkForAppUpdatesManual(onUpdateAvailable: (() -> Unit)? = null) {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = repo.fetchAppUpdateConfig()
            _appUpdateConfig.value = cfg
            val eval = AppUpdateManager.evaluateUpdate(
                config = cfg,
                installedVersionCode = BuildConfig.VERSION_CODE,
                dismissedVersionCode = 0
            )
            if (eval.hasUpdate) {
                withContext(Dispatchers.Main) {
                    onUpdateAvailable?.invoke()
                }
            } else {
                showToast("التطبيق محدث لأحدث إصدار (${BuildConfig.VERSION_NAME})")
            }
        }
    }

    fun dismissOptionalUpdate() {
        val cfg = uiState.value.appUpdateConfig ?: return
        val eval = AppUpdateManager.evaluateUpdate(cfg, BuildConfig.VERSION_CODE, 0)
        if (eval.isMandatory) return
        viewModelScope.launch(Dispatchers.IO) {
            repo.dismissOptionalUpdate(cfg.versionCode)
        }
    }

    fun clearApkDownloadError() {
        _apkDownloadError.value = null
    }

    fun downloadVerifiedApk(onInstallResult: (InstallLaunchResult) -> Unit) {
        val cfg = uiState.value.appUpdateConfig ?: return
        if (_apkDownloadProgress.value != null) return
        _apkDownloadError.value = null
        _apkDownloadProgress.value = 0

        viewModelScope.launch(Dispatchers.IO) {
            val res = AppUpdateManager.downloadAndVerifyApk(
                context = getApplication(),
                config = cfg,
                onProgress = { pct -> _apkDownloadProgress.value = pct }
            )
            _apkDownloadProgress.value = null
            when (res) {
                is ApkDownloadResult.VerifiedReady -> {
                    _readyApkPath.value = res.apkFile.absolutePath
                    val launchRes = AppUpdateManager.launchApkInstall(getApplication(), res.apkFile)
                    withContext(Dispatchers.Main) {
                        onInstallResult(launchRes)
                    }
                }
                is ApkDownloadResult.Rejected -> {
                    _apkDownloadError.value = res.reason
                }
            }
        }
    }

    fun retryLaunchApkInstall(onInstallResult: (InstallLaunchResult) -> Unit) {
        val path = _readyApkPath.value ?: return
        val file = File(path)
        val res = AppUpdateManager.launchApkInstall(getApplication(), file)
        onInstallResult(res)
    }

    fun publishAppUpdate(
        versionName: String,
        versionCode: Int,
        apkUrl: String,
        sha256: String,
        changelog: String,
        updateType: String,
        minSupportedVersionCode: Int,
        isActive: Boolean,
        onDone: (Result<AppUpdateConfig>) -> Unit
    ) {
        val sess = _session.value ?: return
        if (!sess.active || sess.role != "super_admin") return
        _isPublishingUpdate.value = true
        viewModelScope.launch(Dispatchers.IO) {
            val res = repo.publishAppUpdateConfig(
                actor = sess,
                versionName = versionName,
                versionCode = versionCode,
                apkUrl = apkUrl,
                sha256 = sha256,
                changelog = changelog,
                updateType = updateType,
                minSupportedVersionCode = minSupportedVersionCode,
                isActive = isActive
            )
            _isPublishingUpdate.value = false
            res.onSuccess { saved ->
                _appUpdateConfig.value = saved
                showToast("تم نشر بيانات التحديث المركزي بنجاح")
            }
            withContext(Dispatchers.Main) {
                onDone(res)
            }
        }
    }

    fun deactivateAppUpdate(onDone: (Result<AppUpdateConfig>) -> Unit) {
        val sess = _session.value ?: return
        val current = uiState.value.appUpdateConfig ?: return
        if (!sess.active || sess.role != "super_admin") return
        _isPublishingUpdate.value = true
        viewModelScope.launch(Dispatchers.IO) {
            val res = repo.deactivateAppUpdateConfig(sess, current)
            _isPublishingUpdate.value = false
            res.onSuccess { updated ->
                _appUpdateConfig.value = updated
                showToast("تم إيقاف إشعارات التحديث الحالي")
            }
            withContext(Dispatchers.Main) {
                onDone(res)
            }
        }
    }

    fun setSearchQuery(q: String) { _searchQuery.value = q }
    fun setBatchFilter(b: String) { _filterBatch.value = b }
    fun setGovernorateFilter(g: String) {
        _filterGov.value = g
        val s = uiState.value
        if (!YemenData.isDistrictValidForLocation("", g, _filterDist.value, s.districts, s.allContacts, s.geoNodes)) {
            _filterDist.value = ""
            _filterSubDist.value = ""
        } else if (YemenData.isAmanatCapital(g) || !YemenData.isSubDistrictValidForLocation("", g, _filterDist.value, _filterSubDist.value, s.geoNodes, s.allContacts)) {
            _filterSubDist.value = ""
        }
    }
    fun setDistrictFilter(d: String) {
        _filterDist.value = d
        val s = uiState.value
        if (YemenData.isAmanatCapital(_filterGov.value) || !YemenData.isSubDistrictValidForLocation("", _filterGov.value, d, _filterSubDist.value, s.geoNodes, s.allContacts)) {
            _filterSubDist.value = ""
        }
    }
    fun setSubDistrictFilter(sd: String) { _filterSubDist.value = sd }
    fun clearFilters() {
        _filterBatch.value = ""
        _filterGov.value = ""
        _filterDist.value = ""
        _filterSubDist.value = ""
    }
    fun setSortOrder(order: SortOrder) { _sortOrder.value = order }

    fun setTheme(theme: AppThemeId) { savePrefs(_prefs.value.copy(theme = theme)) }
    fun toggleContrast() { savePrefs(_prefs.value.copy(highContrast = !_prefs.value.highContrast)) }
    fun setFontSize(sz: String) { savePrefs(_prefs.value.copy(fontSize = sz)) }
    fun setCardDensity(density: String) { savePrefs(_prefs.value.copy(cardDensity = density)) }
    fun setDisplayToggles(resultsBar: Boolean? = null, countBadge: Boolean? = null, countSearch: Boolean? = null) {
        val cur = _prefs.value
        savePrefs(
            cur.copy(
                showResultsBar = resultsBar ?: cur.showResultsBar,
                showCountBadge = countBadge ?: cur.showCountBadge,
                showCountInSearch = countSearch ?: cur.showCountInSearch
            )
        )
    }

    fun saveOrRequestContact(
        existing: ContactEntity?,
        name: String,
        batchNumber: String,
        governorate: String,
        district: String,
        subDistrict: String,
        village: String,
        street: String,
        email: String,
        whatsapp: String,
        facebook: String,
        instagram: String,
        phones: List<String>,
        customFields: List<CustomFieldItem> = emptyList()
    ) {
        val session = _session.value ?: return
        if (!session.active) return

        val isAmanat = YemenData.isAmanatCapital(governorate)
        val cleanSub = if (isAmanat) "" else subDistrict
        val cleanStreet = if (isAmanat) street else ""

        viewModelScope.launch(Dispatchers.IO) {
            if (session.role == "user") {
                val ok = repo.submitChangeRequest(
                    session = session,
                    existing = existing,
                    name = name,
                    batchNumber = batchNumber,
                    governorate = governorate,
                    district = district,
                    subDistrict = cleanSub,
                    village = village,
                    street = cleanStreet,
                    email = email,
                    whatsapp = whatsapp,
                    facebook = facebook,
                    instagram = instagram,
                    phones = phones,
                    customFields = customFields
                )
                showToast(
                    if (ok) "تم إرسال الطلب للمراجعة والاعتماد"
                    else "يجب توفر اتصال بالإنترنت لإرسال الطلب للمراجعة"
                )
            } else {
                repo.saveContactOfflineFirst(
                    session = session,
                    existing = existing,
                    name = name,
                    batchNumber = batchNumber,
                    country = existing?.country ?: "",
                    governorate = governorate,
                    district = district,
                    subDistrict = cleanSub,
                    village = village,
                    street = cleanStreet,
                    email = email,
                    whatsapp = whatsapp,
                    facebook = facebook,
                    instagram = instagram,
                    phones = phones,
                    customFields = customFields
                )
                showToast(if (existing == null) "تمت إضافة جهة الاتصال" else "تم حفظ التعديلات")
            }
        }
    }

    fun reviewChangeRequest(req: ChangeRequestEntity, decision: String, note: String = "") {
        val session = _session.value ?: return
        if (!session.active || session.role == "user") return
        viewModelScope.launch(Dispatchers.IO) {
            val ok = repo.reviewChangeRequest(session, req, decision, note)
            showToast(
                when {
                    !ok -> "تعذر تنفيذ المراجعة، تحقق من الاتصال"
                    decision == "approved" -> "تم اعتماد الطلب وتحديث الدليل"
                    else -> "تم رفض الطلب"
                }
            )
        }
    }

    fun deleteContacts(targets: List<ContactEntity>) {
        val session = _session.value ?: return
        if (!session.active || session.role == "user" || !repo.isOnline()) return
        viewModelScope.launch(Dispatchers.IO) {
            repo.softDeleteContactsOnline(session, targets)
            showToast("تم النقل إلى سلة المحذوفات")
        }
    }

    fun logExport(format: String, count: Int) {
        val session = _session.value ?: return
        if (!session.active) return
        viewModelScope.launch(Dispatchers.IO) {
            repo.writeAuditLogBestEffort(
                session = session,
                action = "export",
                targetId = null,
                targetName = format,
                details = "تصدير $count جهة اتصال بصيغة $format من التطبيق"
            )
        }
    }

    fun signOut() {
        viewModelScope.launch(Dispatchers.IO) {
            listeners.forEach { it.remove() }
            listeners = emptyList()
            repo.clearUserSessionOnly()
            _session.value = null
            _authError.value = null
            _authSuccess.value = null
        }
    }

    override fun onCleared() {
        super.onCleared()
        listeners.forEach { it.remove() }
        appUpdateListener?.remove()
        networkCallback?.let { cb ->
            runCatching {
                val cm = getApplication<Application>().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
                cm.unregisterNetworkCallback(cb)
            }
        }
    }
}
