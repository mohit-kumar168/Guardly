Pod::Spec.new do |s|
  s.name = 'GuardlyProtection'
  s.version = '1.0.0'
  s.summary = 'Guardly Screen Time integration'
  s.description = 'Applies signed child policy with Screen Time frameworks.'
  s.author = 'Guardly'
  s.homepage = 'https://github.com/studio-brahma/Guardly'
  s.license = { :type => 'Private' }
  s.platform = :ios, '16.4'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.swift_version = '5.9'
end
