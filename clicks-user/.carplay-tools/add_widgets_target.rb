require "xcodeproj"

proj_path = File.expand_path("../ios/Runner.xcodeproj", __dir__)
p = Xcodeproj::Project.open(proj_path)
abort "SanadWidgets already exists" if p.targets.any? { |t| t.name == "SanadWidgets" }

runner = p.targets.find { |t| t.name == "Runner" }
team = "UMR6TQG24L"

ext = p.new_target(:app_extension, "SanadWidgets", :ios, "16.6", p.products_group, :swift)

def variant(p, group, name, langs, dir)
  vg = group.new_variant_group(name)
  langs.each do |l|
    ref = vg.new_reference("#{l}.lproj/#{name}")
    ref.name = l
    ref.last_known_file_type = "text.plist.strings"
  end
  vg
end

# Extension sources
wgroup = p.main_group.new_group("SanadWidgets", "SanadWidgets")
%w[SanadWidgetsBundle.swift SOSTheme.swift SOSWidget.swift SOSLockWidget.swift SOSLiveActivity.swift SOSControl.swift].each do |f|
  ext.source_build_phase.add_file_reference(wgroup.new_reference(f))
end
wgroup.new_reference("Info.plist")
wgroup.new_reference("SanadWidgets.entitlements")
xcconfig = wgroup.new_reference("SanadWidgets.xcconfig")

# Shared by the app and the extension
sgroup = p.main_group.new_group("SanadShared", "SanadShared")
%w[SharedStore.swift SharedKeychain.swift SanadActivityAttributes.swift CarStrings.swift SanadAPI.swift LocationFix.swift SOSLiveActivities.swift SOSEngine.swift Intents.swift].each do |f|
  ref = sgroup.new_reference(f)
  ext.source_build_phase.add_file_reference(ref)
  runner.source_build_phase.add_file_reference(ref)
end
loc = variant(p, sgroup, "Localizable.strings", %w[en ar], "SanadShared")
ext.resources_build_phase.add_file_reference(loc)
runner.resources_build_phase.add_file_reference(loc)

# App-only
rgroup = p.main_group.children.find { |g| g.display_name == "Runner" }
%w[CarBridge.swift SanadShortcuts.swift].each do |f|
  runner.source_build_phase.add_file_reference(rgroup.new_reference(f))
end
shortcuts = variant(p, rgroup, "AppShortcuts.strings", %w[en ar], "Runner")
runner.resources_build_phase.add_file_reference(shortcuts)

# Build settings
ext.build_configurations.each do |c|
  c.base_configuration_reference = xcconfig
  s = c.build_settings
  s["PRODUCT_BUNDLE_IDENTIFIER"] = "com.roya.clicksUser.SanadWidgets"
  s["PRODUCT_NAME"] = "$(TARGET_NAME)"
  s["INFOPLIST_FILE"] = "SanadWidgets/Info.plist"
  s["GENERATE_INFOPLIST_FILE"] = "NO"
  s["CODE_SIGN_ENTITLEMENTS"] = "SanadWidgets/SanadWidgets.entitlements"
  s["CODE_SIGN_STYLE"] = "Automatic"
  s["CODE_SIGN_IDENTITY"] = "Apple Development"
  s["DEVELOPMENT_TEAM"] = team
  s["IPHONEOS_DEPLOYMENT_TARGET"] = "16.6"
  s["TARGETED_DEVICE_FAMILY"] = "1,2"
  s["SWIFT_VERSION"] = "5.0"
  s["SKIP_INSTALL"] = "YES"
  s["APPLICATION_EXTENSION_API_ONLY"] = "YES"
  s["CURRENT_PROJECT_VERSION"] = "$(FLUTTER_BUILD_NUMBER)"
  s["MARKETING_VERSION"] = "$(FLUTTER_BUILD_NAME)"
  s["LD_RUNPATH_SEARCH_PATHS"] = ["$(inherited)", "@executable_path/Frameworks", "@executable_path/../../Frameworks"]
  s["ASSETCATALOG_COMPILER_WIDGET_BACKGROUND_COLOR_NAME"] = ""
  s["SUPPORTED_PLATFORMS"] = "iphoneos iphonesimulator"
  s["SUPPORTS_MACCATALYST"] = "NO"
  s["SWIFT_ACTIVE_COMPILATION_CONDITIONS"] = c.name == "Debug" ? "DEBUG $(inherited)" : "$(inherited)"
  if c.name == "Debug"
    s["SWIFT_OPTIMIZATION_LEVEL"] = "-Onone"
  else
    s["SWIFT_COMPILATION_MODE"] = "wholemodule"
    s["SWIFT_OPTIMIZATION_LEVEL"] = "-O"
  end
end

# Embed in the app, before Flutter's "Thin Binary" script (else a build cycle)
runner.add_dependency(ext)
embed = p.new(Xcodeproj::Project::Object::PBXCopyFilesBuildPhase)
embed.name = "Embed Foundation Extensions"
embed.dst_subfolder_spec = "13"
embed.dst_path = ""
bf = embed.add_file_reference(ext.product_reference)
bf.settings = { "ATTRIBUTES" => ["RemoveHeadersOnCopy"] }
thin = runner.build_phases.index { |ph| ph.respond_to?(:name) && ph.name == "Thin Binary" }
runner.build_phases.insert(thin, embed)

attrs = p.root_object.attributes["TargetAttributes"] ||= {}
attrs[ext.uuid] = { "CreatedOnToolsVersion" => "26.4" }
caps = (attrs[runner.uuid] ||= {})["SystemCapabilities"] ||= {}
caps["com.apple.ApplicationGroups.iOS"] = { "enabled" => "1" }
caps["com.apple.Keychain"] = { "enabled" => "1" }
attrs[ext.uuid]["SystemCapabilities"] = {
  "com.apple.ApplicationGroups.iOS" => { "enabled" => "1" },
  "com.apple.Keychain" => { "enabled" => "1" },
}

p.save
puts "added SanadWidgets (#{ext.uuid})"
