execute_process(COMMAND "${RIVER_GTO}" --profiles
  RESULT_VARIABLE status OUTPUT_VARIABLE catalog ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0")
  message(FATAL_ERROR "Profile listing failed (${status}): ${diagnostic}")
endif()
string(REGEX MATCHALL "[^\r\n]+" rows "${catalog}")
list(LENGTH rows count)
if(NOT count EQUAL 19)
  message(FATAL_ERROR "Expected 19 listed profiles, got ${count}")
endif()
set(depth_count 0)
foreach(row IN LISTS rows)
  string(REPLACE "\t" ";" columns "${row}")
  list(LENGTH columns column_count)
  math(EXPR depth_count "${depth_count} + ${column_count} - 3")
endforeach()
if(NOT depth_count EQUAL 65)
  message(FATAL_ERROR "Expected 65 listed profile and depth pairs, got ${depth_count}")
endif()

execute_process(COMMAND "${RIVER_GTO}" solve "${EXAMPLE}"
  RESULT_VARIABLE status OUTPUT_VARIABLE result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0")
  message(FATAL_ERROR "Example solve failed (${status}): ${diagnostic}")
endif()
if(NOT result MATCHES "\"profile\":\"CashHuGeneral_HuNL100R100\"" OR
   NOT result MATCHES "\"threads_used\":2" OR
   NOT result MATCHES "\"nash_conv\":[0-9]" OR
   NOT result MATCHES "\"strategy\":\\[\\{")
  message(FATAL_ERROR "The example does not include the expected result fields: ${result}")
endif()

execute_process(COMMAND "${RIVER_GTO}" compact "${EXAMPLE}" --float
  RESULT_VARIABLE status OUTPUT_VARIABLE compact_result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0")
  message(FATAL_ERROR "Compact example solve failed (${status}): ${diagnostic}")
endif()
if(NOT compact_result MATCHES "\"schema\":\"river-gto-compact-river/v1\"" OR
   NOT compact_result MATCHES "\"algorithm\":\"dcfr\"" OR
   NOT compact_result MATCHES "\"equity\":[0-9]")
  message(FATAL_ERROR "Compact example output missing schema or equity: ${compact_result}")
endif()

execute_process(COMMAND "${RIVER_GTO}" compact "${EXAMPLE}" --cfr+
  RESULT_VARIABLE status OUTPUT_VARIABLE result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0" OR NOT result MATCHES "\"algorithm\":\"cfr_plus\"")
  message(FATAL_ERROR "Compact CFR+ must be selectable (${status}): ${diagnostic}")
endif()

execute_process(COMMAND "${RIVER_GTO}" compact "${EXAMPLE}" --vanilla
  RESULT_VARIABLE status OUTPUT_VARIABLE result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "2" OR NOT result STREQUAL "" OR
   NOT diagnostic MATCHES "compact solver supports only CFR\\+ and DCFR")
  message(FATAL_ERROR "Compact Vanilla must be rejected (${status}): ${diagnostic}")
endif()

execute_process(COMMAND "${RIVER_GTO}" sample "${EXAMPLE}" 42 --cfr+ --eval 64
  RESULT_VARIABLE status OUTPUT_VARIABLE sample_result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0")
  message(FATAL_ERROR "Sampled eval example failed (${status}): ${diagnostic}")
endif()
if(NOT sample_result MATCHES "\"schema\":\"river-gto-sampled/v1\"" OR
   NOT sample_result MATCHES "\"sampled_br_evaluation\":\"holdout\"" OR
   NOT sample_result MATCHES "\"sampled_nash_conv\":-?[0-9]" OR
   NOT sample_result MATCHES "\"equity\":")
  message(FATAL_ERROR "Sampled eval output missing sampled_nash_conv or equity: ${sample_result}")
endif()

set(invalid_model "${CMAKE_CURRENT_BINARY_DIR}/invalid-model.gto")
file(WRITE "${invalid_model}" "river-gto-v1\nmode\n")
execute_process(COMMAND "${RIVER_GTO}" solve "${invalid_model}"
  RESULT_VARIABLE status OUTPUT_VARIABLE result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "2" OR NOT result STREQUAL "" OR NOT diagnostic MATCHES "river-gto:")
  message(FATAL_ERROR "Malformed model must produce a diagnostic and status 2, got ${status}: ${diagnostic}${result}")
endif()
